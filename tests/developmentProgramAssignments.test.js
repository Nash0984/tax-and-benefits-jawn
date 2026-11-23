import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/database/openDatabase.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { assignDevelopmentProgramAccess } from '../src/seed/developmentProgramAssignments.js';
import { provisionDevelopmentAccounts } from '../src/seed/developmentAccounts.js';

const secret = 'development-account-assignment-test-secret-material';

function fakeClerk() {
  const identities = [];
  return {
    users: {
      getUserList: async ({ externalId }) => ({
        data: identities.filter((user) => externalId.includes(user.externalId)),
      }),
      createUser: async (input) => {
        const identity = {
          ...input,
          id: `user_${identities.length + 1}`,
          emailAddresses: input.emailAddress.map((emailAddress) => ({
            emailAddress,
            verification: { status: 'verified' },
          })),
        };
        delete identity.password;
        identities.push(identity);
        return identity;
      },
    },
  };
}

test('development staff receive only the seeded agency program assignments, idempotently and with audit history', async () => {
  const db = openDatabase(':memory:');
  try {
    await provisionDevelopmentAccounts({
      db,
      agencyId: 'california-demo',
      clerk: fakeClerk(),
      secret,
    });

    const first = assignDevelopmentProgramAccess({
      db,
      agencyId: 'california-demo',
      programCodes: ['SNAP', 'CA_MEDICAID', 'SNAP'],
    });
    assert.equal(first.assignmentsAdded, 6);
    assert.deepEqual(first.programCodes, ['SNAP', 'CA_MEDICAID']);
    assert.deepEqual(first.skippedKinds, []);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM staff_program_assignments WHERE agency_id=?')
      .get('california-demo').count, 6);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM audit_log WHERE event=?')
      .get('staff.program_assigned').count, 6);
    assert.equal(verifyAuditLog(db).ok, true);

    const second = assignDevelopmentProgramAccess({
      db,
      agencyId: 'california-demo',
      programCodes: ['SNAP', 'CA_MEDICAID'],
    });
    assert.equal(second.assignmentsAdded, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM audit_log WHERE event=?')
      .get('staff.program_assigned').count, 6);
  } finally {
    db.close();
  }
});

test('development program assignments reject invalid scopes and production use', async () => {
  const db = openDatabase(':memory:');
  try {
    await provisionDevelopmentAccounts({
      db,
      agencyId: 'california-demo',
      clerk: fakeClerk(),
      secret,
    });
    assert.throws(() => assignDevelopmentProgramAccess({
      db,
      agencyId: 'california-demo',
      programCodes: ['SNAP; DROP TABLE staff_users'],
    }), /valid program codes/);

    const previousEnvironment = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      assert.throws(() => assignDevelopmentProgramAccess({
        db,
        agencyId: 'california-demo',
        programCodes: ['SNAP'],
      }), /disabled in production/);
    } finally {
      if (previousEnvironment === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousEnvironment;
    }
    assert.equal(verifyAuditLog(db).ok, true);
  } finally {
    db.close();
  }
});
