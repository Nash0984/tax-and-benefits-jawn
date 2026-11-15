import { hkdfSync } from 'node:crypto';
import { createStaffAuth } from '../auth/staffAuth.js';

export const DEVELOPMENT_ACCOUNT_ROLES = Object.freeze([
  { kind: 'agency-owner', label: 'Agency owner', role: 'admin', name: 'Alex Morgan', username: 'synthetic.owner' },
  { kind: 'administrator', label: 'Administrator', role: 'admin', name: 'Sam Rivera', username: 'synthetic.admin' },
  { kind: 'caseworker', label: 'Caseworker', role: 'caseworker', name: 'Jordan Ellis', username: 'synthetic.caseworker' },
]);

export function developmentAccount(agencyId, kind) {
  const role = DEVELOPMENT_ACCOUNT_ROLES.find((item) => item.kind === kind);
  if (!role || !/^[a-z0-9-]{3,64}$/.test(agencyId)) throw new Error('Invalid development account scope.');
  return {
    ...role, agencyId,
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
  return `${Buffer.from(hkdfSync('sha256', secret, 'jawn-development-accounts-v1',
    account.externalId, 32)).toString('base64url')}aA1!`;
}

export function assertDevelopmentProvisioning() {
  if (process.env.NODE_ENV === 'production' || !process.env.CLERK_SECRET_KEY?.startsWith('sk_test_')) {
    throw new Error('Account hydration requires development mode and a Clerk development instance.');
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
    const registry = db.prepare('SELECT * FROM development_staff_accounts WHERE username=?').get(account.username);
    const existing = staff.listUsers().find((user) => user.username === account.username);
    if (existing && (!registry || registry.external_id !== account.externalId)) {
      throw new Error('A development username is already owned by an unrelated account; nothing was replaced.');
    }
    // Reserve before external work so an interrupted run can safely resume.
    db.prepare(`INSERT OR IGNORE INTO development_staff_accounts
      (username, external_id, agency_id, kind) VALUES (?, ?, ?, ?)`)
      .run(account.username, account.externalId, agencyId, account.kind);
    const listed = await clerk.users.getUserList({ externalId: [account.externalId], limit: 2 });
    if (listed.data.length > 1) throw new Error('Development identity collision.');
    const identity = listed.data[0] ?? await clerk.users.createUser({
      externalId: account.externalId,
      emailAddress: [account.email],
      password: developmentPassword(secret, account),
      firstName: account.name.split(' ')[0],
      lastName: account.name.split(' ').slice(1).join(' '),
      privateMetadata: { jawnDevelopment: { version: 1, agencyId, kind: account.kind } },
    });
    const marker = identity.privateMetadata?.jawnDevelopment;
    if (marker?.version !== 1 || marker.agencyId !== agencyId || marker.kind !== account.kind
      || identity.externalId !== account.externalId
      || !identity.emailAddresses.some((email) => email.emailAddress === account.email
        && email.verification?.status === 'verified')) {
      throw new Error('Development identity provenance or verified email does not match.');
    }
    const linked = staff.userForClerkId(identity.id);
    if (!linked) {
      const actor = 'synthetic development account provisioning';
      const grant = existing
        ? { link: staff.issueClerkLink(account.username, actor, account.email) }
        : staff.createClerkGrant({
          username: account.username, displayName: `${account.name} (Synthetic)`,
          role: account.role, inviteEmail: account.email,
        }, actor);
      staff.linkClerkAccount({ code: grant.link.code }, identity.id, account.email);
    } else if (linked.username !== account.username || linked.role !== account.role) {
      throw new Error('An existing development identity has a different staff assignment; no access was changed.');
    }
    if (account.kind === 'agency-owner' && !staff.hasOwner()) {
      staff.assignOwner(account.username, 'synthetic development account provisioning');
    }
    db.prepare('UPDATE development_staff_accounts SET clerk_id=? WHERE username=?').run(identity.id, account.username);
    accounts.push({ kind: account.kind, email: account.email, user: staff.userForClerkId(identity.id) });
  }
  return accounts;
}
