import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/database/openDatabase.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import {
  developmentAccount, developmentPassword, provisionDevelopmentAccounts,
} from '../src/seed/developmentAccounts.js';

const secret = 'synthetic-test-only-domain-separation-material';
function fakeClerk() {
  const identities = [];
  return {
    identities,
    users: {
      getUserList: async ({ externalId }) => ({ data: identities.filter((user) => externalId.includes(user.externalId)) }),
      createUser: async (input) => {
        assert.ok(input.password.length >= 40);
        const user = { ...input, id: `user_seed${identities.length + 1}`,
          emailAddresses: input.emailAddress.map((emailAddress) => ({ emailAddress, verification: { status: 'verified' } })) };
        delete user.password;
        identities.push(user);
        return user;
      },
    },
  };
}

test('development passwords are distinct by agency and role without saved plaintext', () => {
  const first = developmentPassword(secret, developmentAccount('california-demo', 'caseworker'));
  assert.equal(first, developmentPassword(secret, developmentAccount('california-demo', 'caseworker')));
  assert.notEqual(first, developmentPassword(secret, developmentAccount('oregon-demo', 'caseworker')));
  assert.notEqual(first, developmentPassword(secret, developmentAccount('california-demo', 'administrator')));
  assert.throws(() => developmentPassword('', developmentAccount('california-demo', 'caseworker')));
});

test('real staff grants are linked idempotently, owner is agency-bound, audit remains intact', async () => {
  const db = openDatabase(':memory:');
  try {
    const clerk = fakeClerk();
    const accounts = await provisionDevelopmentAccounts({ db, clerk, secret, agencyId: 'california-demo' });
    assert.equal(accounts.length, 3);
    assert.equal(accounts.find((account) => account.kind === 'agency-owner').user.isOwner, true);
    assert.equal(accounts.find((account) => account.kind === 'caseworker').user.role, 'caseworker');
    const count = db.prepare('SELECT COUNT(*) n FROM audit_log').get().n;
    await provisionDevelopmentAccounts({ db, clerk, secret, agencyId: 'california-demo' });
    assert.equal(clerk.identities.length, 3);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM staff_users').get().n, 3);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_log').get().n, count);
    assert.equal(verifyAuditLog(db).ok, true);
    assert.equal(JSON.stringify(db.prepare('SELECT * FROM development_staff_accounts').all()).includes(secret), false);
  } finally { db.close(); }
});
