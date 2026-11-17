import { hkdfSync } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';
import { createStaffAuth } from '../auth/staffAuth.js';
import { createApplicantAuth } from '../auth/applicantAuth.js';
import { createPersonAuth } from '../auth/personAuth.js';
import { createResidentAccounts } from '../resident/residentAccounts.js';

export const DEVELOPMENT_ACCOUNT_ROLES = Object.freeze([
  {
    kind: 'agency-owner',
    label: 'Agency owner',
    role: 'admin',
    name: 'Alex Morgan',
    username: 'synthetic.owner',
  },
  {
    kind: 'administrator',
    label: 'Administrator',
    role: 'admin',
    name: 'Sam Rivera',
    username: 'synthetic.admin',
  },
  {
    kind: 'caseworker',
    label: 'Caseworker',
    role: 'caseworker',
    name: 'Jordan Ellis',
    username: 'synthetic.caseworker',
  },
]);

export const DEVELOPMENT_RESIDENTS = Object.freeze([
  { kind: 'resident-income', name: 'Casey Lee' },
  { kind: 'resident-program-case', name: 'Riley Chen' },
]);

export function developmentAccount(agencyId, kind) {
  const role = DEVELOPMENT_ACCOUNT_ROLES.find((item) => item.kind === kind);
  if (!role || !/^[a-z0-9-]{3,64}$/.test(agencyId))
    throw new Error('Invalid development account scope.');
  return {
    ...role,
    agencyId,
    externalId: `jawn-development-v1:${agencyId}:${kind}`,
    email: `jawn.${agencyId}.${kind}@example.com`,
  };
}

// Domain-separated credentials stay out of source, files, API responses and logs.
// Operator access uses short-lived Clerk tickets, not emailed fictional inboxes.
export function developmentPassword(secret, account) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('A strong SESSION_SECRET is required to provision development accounts.');
  }
  return `${Buffer.from(
    hkdfSync('sha256', secret, 'jawn-development-accounts-v1', account.externalId, 32),
  ).toString('base64url')}aA1!`;
}

export function developmentResidentAccount(agencyId, kind) {
  const resident = DEVELOPMENT_RESIDENTS.find((item) => item.kind === kind);
  if (!resident || !/^[a-z0-9-]{3,64}$/.test(agencyId))
    throw new Error('Invalid resident account scope.');
  return {
    ...resident,
    agencyId,
    externalId: `jawn-development-v1:${agencyId}:${kind}`,
    email: `jawn.${agencyId}.${kind}@example.com`,
  };
}

export function developmentResidentPassword(secret, account) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('A strong SESSION_SECRET is required to provision development accounts.');
  }
  return `${Buffer.from(
    hkdfSync('sha256', secret, 'jawn-development-resident-accounts-v1', account.externalId, 32),
  ).toString('base64url')}aA1!`;
}

export function assertDevelopmentProvisioning() {
  if (
    process.env.NODE_ENV === 'production' ||
    !process.env.CLERK_SECRET_KEY?.startsWith('sk_test_')
  ) {
    throw new Error(
      'Account hydration requires development mode and a Clerk development instance.',
    );
  }
}

export async function provisionDevelopmentAccounts({ db, agencyId, clerk, secret }) {
  const staff = createStaffAuth({ db });
  db.exec(`CREATE TABLE IF NOT EXISTS development_staff_accounts (
    username TEXT PRIMARY KEY, external_id TEXT NOT NULL UNIQUE, clerk_id TEXT,
    agency_id TEXT NOT NULL, kind TEXT NOT NULL
  )`);
  const accounts = [];
  for (const role of DEVELOPMENT_ACCOUNT_ROLES) {
    const account = developmentAccount(agencyId, role.kind);
    const registry = db
      .prepare('SELECT * FROM development_staff_accounts WHERE username=?')
      .get(account.username);
    const existing = staff.listUsers().find((user) => user.username === account.username);
    if (existing && (!registry || registry.external_id !== account.externalId)) {
      throw new Error(
        'A development username is already owned by an unrelated account; nothing was replaced.',
      );
    }
    // Reserve before external work so an interrupted run can safely resume.
    db.prepare(
      `INSERT OR IGNORE INTO development_staff_accounts
      (username, external_id, agency_id, kind) VALUES (?, ?, ?, ?)`,
    ).run(account.username, account.externalId, agencyId, account.kind);
    const listed = await clerk.users.getUserList({ externalId: [account.externalId], limit: 2 });
    if (listed.data.length > 1) throw new Error('Development identity collision.');
    const identity =
      listed.data[0] ??
      (await clerk.users.createUser({
        externalId: account.externalId,
        emailAddress: [account.email],
        password: developmentPassword(secret, account),
        firstName: account.name.split(' ')[0],
        lastName: account.name.split(' ').slice(1).join(' '),
        privateMetadata: { jawnDevelopment: { version: 1, agencyId, kind: account.kind } },
      }));
    const marker = identity.privateMetadata?.jawnDevelopment;
    if (
      marker?.version !== 1 ||
      marker.agencyId !== agencyId ||
      marker.kind !== account.kind ||
      identity.externalId !== account.externalId ||
      !identity.emailAddresses.some(
        (email) =>
          email.emailAddress === account.email && email.verification?.status === 'verified',
      )
    ) {
      throw new Error('Development identity provenance or verified email does not match.');
    }
    const linked = staff.userForClerkId(identity.id);
    if (!linked) {
      const actor = 'synthetic development account provisioning';
      const grant = existing
        ? { link: staff.issueClerkLink(account.username, actor, account.email) }
        : staff.createClerkGrant(
            {
              username: account.username,
              displayName: `${account.name} (Synthetic)`,
              role: account.role,
              inviteEmail: account.email,
            },
            actor,
          );
      staff.linkClerkAccount({ code: grant.link.code }, identity.id, account.email);
    } else if (linked.username !== account.username || linked.role !== account.role) {
      throw new Error(
        'An existing development identity has a different staff assignment; no access was changed.',
      );
    }
    if (account.kind === 'agency-owner' && !staff.hasOwner()) {
      staff.assignOwner(account.username, 'synthetic development account provisioning');
    }
    db.prepare('UPDATE development_staff_accounts SET clerk_id=? WHERE username=?').run(
      identity.id,
      account.username,
    );
    accounts.push({
      kind: account.kind,
      email: account.email,
      user: staff.userForClerkId(identity.id),
    });
  }
  return accounts;
}

export async function provisionDevelopmentResidents({ clerk, secret, agencyId }) {
  const accounts = [];
  for (const resident of DEVELOPMENT_RESIDENTS) {
    const account = developmentResidentAccount(agencyId, resident.kind);
    const listed = await clerk.users.getUserList({ externalId: [account.externalId], limit: 2 });
    if (listed.data.length > 1) throw new Error('Development resident identity collision.');
    const identity =
      listed.data[0] ??
      (await clerk.users.createUser({
        externalId: account.externalId,
        emailAddress: [account.email],
        password: developmentResidentPassword(secret, account),
        firstName: account.name.split(' ')[0],
        lastName: account.name.split(' ').slice(1).join(' '),
        privateMetadata: { jawnDevelopmentResident: { version: 1, agencyId, kind: account.kind } },
      }));
    const marker = identity.privateMetadata?.jawnDevelopmentResident;
    if (
      marker?.version !== 1 ||
      marker.agencyId !== agencyId ||
      marker.kind !== account.kind ||
      identity.externalId !== account.externalId ||
      !identity.emailAddresses.some(
        (email) =>
          email.emailAddress === account.email && email.verification?.status === 'verified',
      )
    ) {
      throw new Error('Development resident identity provenance or verified email does not match.');
    }
    accounts.push({ ...account, clerkId: identity.id });
  }
  return accounts;
}

export function linkDevelopmentResidents({
  db,
  agency,
  residents,
  credentials,
  credentialsPath,
  clock = () => new Date(),
}) {
  if (
    !Array.isArray(residents) ||
    residents.length !== DEVELOPMENT_RESIDENTS.length ||
    !credentials ||
    credentials.agencyId !== agency.agencyId
  ) {
    throw new Error('Synthetic resident identities and agency-scoped access codes are required.');
  }
  const applicantAuth = createApplicantAuth({ db, clock });
  const personAuth = createPersonAuth({ db, clock });
  const residentAccounts = createResidentAccounts({
    db,
    agencyId: agency.agencyId,
    agencyName: agency.displayName,
    jurisdictionCode: agency.stateCode ?? 'US',
    applicantAuth,
    personAuth,
    applications: {},
    programCases: {},
    clock,
  });
  const incomeAccess =
    credentials.applicants.find((item) => item.workflow === 'applicant-awaiting') ??
    credentials.applicants[0];
  const programAccess = credentials.programApplicants?.[0];
  for (const resident of residents) residentAccounts.createAccount(resident.clerkId);
  if (!incomeAccess) throw new Error('Synthetic income application access was not provisioned.');
  let codesRenewed = false;
  if (!residentAccounts.hasLink(residents[0].clerkId, 'income', incomeAccess.applicationNumber)) {
    residentAccounts.link(residents[0].clerkId, {
      kind: 'income',
      applicationNumber: incomeAccess.applicationNumber,
      code: incomeAccess.code,
    });
    const caseId = db
      .prepare('SELECT id FROM cases WHERE application_number=?')
      .get(incomeAccess.applicationNumber)?.id;
    if (!caseId)
      throw new Error('The synthetic income application disappeared after resident linking.');
    Object.assign(incomeAccess, applicantAuth.issueCode(caseId, 'synthetic-resident-link-refresh'));
    codesRenewed = true;
  }
  if (programAccess) {
    if (
      !residentAccounts.hasLink(residents[1].clerkId, 'program-case', programAccess.programCaseId)
    ) {
      residentAccounts.link(residents[1].clerkId, {
        kind: 'program-case',
        caseId: programAccess.programCaseId,
        personId: programAccess.personId,
        code: programAccess.code,
      });
      Object.assign(
        programAccess,
        personAuth.issueCode(programAccess.personId, 'synthetic-resident-link-refresh'),
      );
      codesRenewed = true;
    }
  } else {
    const secondIncome = credentials.applicants.find(
      (item) => item.applicationNumber !== incomeAccess.applicationNumber,
    );
    if (
      secondIncome &&
      !residentAccounts.hasLink(residents[1].clerkId, 'income', secondIncome.applicationNumber)
    ) {
      residentAccounts.link(residents[1].clerkId, {
        kind: 'income',
        applicationNumber: secondIncome.applicationNumber,
        code: secondIncome.code,
      });
      const caseId = db
        .prepare('SELECT id FROM cases WHERE application_number=?')
        .get(secondIncome.applicationNumber)?.id;
      if (!caseId)
        throw new Error('The synthetic income application disappeared after resident linking.');
      Object.assign(
        secondIncome,
        applicantAuth.issueCode(caseId, 'synthetic-resident-link-refresh'),
      );
      codesRenewed = true;
    }
  }
  if (codesRenewed && credentialsPath) {
    writeFileSync(credentialsPath, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600 });
    chmodSync(credentialsPath, 0o600);
  }
  return residents.map(({ kind, email }) => ({ kind, email }));
}
