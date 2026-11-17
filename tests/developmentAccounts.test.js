import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDatabase } from '../src/database/openDatabase.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { createApplicantAuth } from '../src/auth/applicantAuth.js';
import { createPersonAuth } from '../src/auth/personAuth.js';
import { seedSampleCases } from '../src/seed/seedSampleCases.js';
import {
  developmentAccount,
  developmentPassword,
  developmentResidentAccount,
  developmentResidentPassword,
  linkDevelopmentResidents,
  provisionDevelopmentAccounts,
  provisionDevelopmentResidents,
} from '../src/seed/developmentAccounts.js';

const secret = 'synthetic-test-only-domain-separation-material';
const sampleCases = JSON.parse(readFileSync(new URL('../sample/cases.json', import.meta.url)));
function fakeClerk() {
  const identities = [];
  return {
    identities,
    users: {
      getUserList: async ({ externalId }) => ({
        data: identities.filter((user) => externalId.includes(user.externalId)),
      }),
      createUser: async (input) => {
        assert.ok(input.password.length >= 40);
        const user = {
          ...input,
          id: `user_seed${identities.length + 1}`,
          emailAddresses: input.emailAddress.map((emailAddress) => ({
            emailAddress,
            verification: { status: 'verified' },
          })),
        };
        delete user.password;
        identities.push(user);
        return user;
      },
    },
  };
}

test('development passwords are distinct by agency and role without saved plaintext', () => {
  const first = developmentPassword(secret, developmentAccount('california-demo', 'caseworker'));
  assert.equal(
    first,
    developmentPassword(secret, developmentAccount('california-demo', 'caseworker')),
  );
  assert.notEqual(
    first,
    developmentPassword(secret, developmentAccount('oregon-demo', 'caseworker')),
  );
  assert.notEqual(
    first,
    developmentPassword(secret, developmentAccount('california-demo', 'administrator')),
  );
  assert.throws(() => developmentPassword('', developmentAccount('california-demo', 'caseworker')));
});

test('resident development identities are distinct and never receive staff grants', async () => {
  const clerk = fakeClerk();
  const residents = await provisionDevelopmentResidents({
    clerk,
    secret,
    agencyId: 'california-demo',
  });
  assert.equal(residents.length, 2);
  assert.notEqual(
    developmentResidentPassword(
      secret,
      developmentResidentAccount('california-demo', 'resident-income'),
    ),
    developmentResidentPassword(
      secret,
      developmentResidentAccount('oregon-demo', 'resident-income'),
    ),
  );
  assert.notEqual(
    developmentResidentPassword(
      secret,
      developmentResidentAccount('california-demo', 'resident-income'),
    ),
    developmentPassword(secret, developmentAccount('california-demo', 'caseworker')),
  );
  await provisionDevelopmentResidents({ clerk, secret, agencyId: 'california-demo' });
  assert.equal(
    clerk.identities.length,
    2,
    'resident Clerk identities are provisioned idempotently',
  );
  assert.equal(
    residents.some(
      (resident) =>
        clerk.identities.find((item) => item.id === resident.clerkId)?.privateMetadata
          ?.jawnDevelopmentResident?.kind !== resident.kind,
    ),
    false,
  );
});

test('fictional development residents are linked to real synthetic application records', async () => {
  const db = openDatabase(':memory:');
  try {
    const clerk = fakeClerk();
    const agencyId = 'california-demo';
    const agency = { agencyId, displayName: 'Synthetic California Agency', stateCode: 'CA' };
    const residents = await provisionDevelopmentResidents({ clerk, secret, agencyId });
    seedSampleCases(db, sampleCases, { clock: () => new Date('2026-11-10T12:00:00.000Z') });
    const incomeCase = db
      .prepare('SELECT id,application_number FROM cases WHERE application_number=?')
      .get('4826');
    const applicantCode = createApplicantAuth({ db }).issueCode(
      incomeCase.id,
      'synthetic test setup',
    );
    const programCaseId = '11111111-1111-4111-8111-111111111111';
    const personId = 'synthetic-program-person';
    db.prepare(
      `INSERT INTO program_cases
      (id,agency_id,reference,person_id,package_id,package_hash,program_code,jurisdiction_code,policy_date,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      programCaseId,
      agencyId,
      'P-RESIDENT',
      personId,
      'synthetic-package',
      'a'.repeat(64),
      'MEDICAID',
      'CA',
      '2026-11-10',
      '2026-11-10T12:00:00.000Z',
      '2026-11-10T12:00:00.000Z',
    );
    const programCode = createPersonAuth({ db }).issueCode(personId, 'synthetic test setup');
    const originalApplicantCode = applicantCode.code;
    const originalProgramCode = programCode.code;
    const credentials = {
      agencyId,
      applicants: [
        {
          workflow: 'applicant-awaiting',
          applicationNumber: incomeCase.application_number,
          code: applicantCode.code,
        },
      ],
      programApplicants: [{ programCaseId, personId, code: programCode.code }],
    };
    const linked = linkDevelopmentResidents({
      db,
      agency,
      residents,
      credentials,
    });
    assert.equal(linked.length, 2);
    assert.equal(
      db
        .prepare(
          'SELECT COUNT(*) AS n FROM resident_memberships WHERE agency_id=? AND disabled_at IS NULL',
        )
        .get(agencyId).n,
      2,
    );
    assert.equal(
      db.prepare('SELECT COUNT(*) AS n FROM resident_case_links WHERE disabled_at IS NULL').get().n,
      2,
    );
    assert.equal(
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM resident_case_links
      WHERE case_kind='income' AND case_key=?`,
        )
        .get(incomeCase.application_number).n,
      1,
    );
    assert.equal(
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM resident_case_links
      WHERE case_kind='program-case' AND case_key=?`,
        )
        .get(programCaseId).n,
      1,
    );
    assert.equal(
      db.prepare('SELECT COUNT(*) AS n FROM staff_users WHERE clerk_user_id IS NOT NULL').get().n,
      0,
    );
    assert.notEqual(credentials.applicants[0].code, originalApplicantCode);
    assert.notEqual(credentials.programApplicants[0].code, originalProgramCode);
    assert.throws(() =>
      createApplicantAuth({ db }).signIn(incomeCase.application_number, originalApplicantCode),
    );
    assert.doesNotThrow(() =>
      createApplicantAuth({ db }).signIn(
        incomeCase.application_number,
        credentials.applicants[0].code,
      ),
    );
    assert.throws(() => createPersonAuth({ db }).signIn(personId, originalProgramCode));
    assert.doesNotThrow(() =>
      createPersonAuth({ db }).signIn(personId, credentials.programApplicants[0].code),
    );
    const issuedIncomeCode = credentials.applicants[0].code;
    linkDevelopmentResidents({ db, agency, residents, credentials });
    assert.equal(
      credentials.applicants[0].code,
      issuedIncomeCode,
      're-hydration preserves usable code-based access',
    );
    assert.equal(verifyAuditLog(db).ok, true);
  } finally {
    db.close();
  }
});

test('real staff grants are linked idempotently, owner is agency-bound, audit remains intact', async () => {
  const db = openDatabase(':memory:');
  try {
    const clerk = fakeClerk();
    const accounts = await provisionDevelopmentAccounts({
      db,
      clerk,
      secret,
      agencyId: 'california-demo',
    });
    assert.equal(accounts.length, 3);
    assert.equal(accounts.find((account) => account.kind === 'agency-owner').user.isOwner, true);
    assert.equal(accounts.find((account) => account.kind === 'caseworker').user.role, 'caseworker');
    const count = db.prepare('SELECT COUNT(*) n FROM audit_log').get().n;
    await provisionDevelopmentAccounts({ db, clerk, secret, agencyId: 'california-demo' });
    assert.equal(clerk.identities.length, 3);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM staff_users').get().n, 3);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM audit_log').get().n, count);
    assert.equal(verifyAuditLog(db).ok, true);
    assert.equal(
      JSON.stringify(db.prepare('SELECT * FROM development_staff_accounts').all()).includes(secret),
      false,
    );
  } finally {
    db.close();
  }
});
