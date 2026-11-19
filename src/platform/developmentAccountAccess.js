import { AppError } from '../errors.js';
import { DEVELOPMENT_ACCOUNT_ROLES, developmentAccount } from '../seed/developmentAccounts.js';

const LIFETIME_SECONDS = 300;
const fail = (status, code, message) => { throw new AppError(status, code, message); };

// An owner-only development operation, never a public impersonation endpoint.
export function registerDevelopmentAccountAccess({
  publicRoute, readJson, agencies, platformOwner, platformIdentity, isShared, issuer,
  clock = () => new Date(),
}) {
  function requireOwner(request) {
    if (!issuer || !isShared(request) || process.env.NODE_ENV === 'production') {
      fail(404, 'not_found', 'Not found.');
    }
    if (!platformIdentity(request)) fail(403, 'platform_owner_required', 'Sign in as the platform owner.');
  }
  function accounts(agency) {
    if (agency.profile.environment !== 'synthetic'
      || !agency.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='development_staff_accounts'").get()) return [];
    return agency.db.prepare(`SELECT d.*, u.role, u.is_owner, u.disabled_at, u.clerk_user_id
      FROM development_staff_accounts d JOIN staff_users u ON u.username=d.username
      WHERE d.agency_id=?`).all(agency.agencyId).map((row) => {
      const definition = DEVELOPMENT_ACCOUNT_ROLES.find((role) => role.kind === row.kind);
      return { ...row, label: definition?.label ?? 'Unavailable role',
        disabled: !definition || row.disabled_at !== null || row.role !== definition.role
          || row.clerk_user_id !== row.clerk_id || !row.clerk_id
          || Boolean(platformOwner.ownerForClerk(row.clerk_id))
          || (row.kind === 'agency-owner' && row.is_owner !== 1) };
    });
  }
  publicRoute('GET', '/api/platform/development/accounts', async (_match, request) => {
    requireOwner(request);
    return { status: 200, body: {
      codeLifetimeSeconds: LIFETIME_SECONDS,
      agencies: [...agencies.values()].filter((agency) => agency.profile.environment === 'synthetic')
        .map((agency) => ({ agencyId: agency.agencyId, displayName: agency.agencyBranding?.get().agencyDisplayName ?? agency.profile.displayName,
          accounts: accounts(agency).map(({ kind, label, username, disabled }) => ({ kind, label, username, disabled })) })),
    } };
  });
  publicRoute('POST', '/api/platform/development/sign-in', async (_match, request) => {
    requireOwner(request);
    const input = await readJson(request);
    if (Object.keys(input).sort().join(',') !== 'agencyId,kind'
      || typeof input.agencyId !== 'string' || typeof input.kind !== 'string') {
      fail(400, 'invalid_development_account', 'Choose an agency and a development role.');
    }
    const agency = agencies.get(input.agencyId);
    const account = agency && accounts(agency).find((row) => row.kind === input.kind && !row.disabled);
    if (!account) fail(404, 'development_account_unavailable', 'This development account is not provisioned or is disabled.');
    const expected = developmentAccount(agency.agencyId, account.kind);
    let identity;
    try { identity = await issuer.getUser(account.clerk_id); }
    catch { fail(503, 'development_identity_unavailable', 'Clerk could not verify the development account. Try again.'); }
    const marker = identity?.privateMetadata?.jawnDevelopment;
    if (!identity || identity.id !== account.clerk_id || identity.externalId !== expected.externalId
      || account.external_id !== expected.externalId || marker?.version !== 1
      || marker.agencyId !== agency.agencyId || marker.kind !== account.kind || identity.banned || identity.locked
      || !identity.emailAddresses?.some((email) => email.emailAddress === expected.email && email.verification?.status === 'verified')) {
      fail(409, 'development_identity_mismatch', 'The account no longer matches its development identity. No code was issued.');
    }
    const details = { agencyId: agency.agencyId, kind: account.kind,
      expiresAt: new Date(clock().getTime() + LIFETIME_SECONDS * 1000).toISOString() };
    const audit = (state) => platformOwner.recordDevelopmentSignIn(request.staffClerkId, agency.db, { ...details, state });
    audit('requested');
    let issued;
    try { issued = await issuer.issue({ userId: account.clerk_id, expiresInSeconds: LIFETIME_SECONDS }); }
    catch {
      audit('failed');
      fail(503, 'development_code_unavailable', 'Clerk could not issue a sign-in code. Try again.');
    }
    if (typeof issued?.id !== 'string' || typeof issued.token !== 'string'
      || issued.token.length === 0 || issued.token.length > 4096) {
      if (typeof issued?.id === 'string') await issuer.revoke(issued.id);
      audit('failed');
      fail(503, 'development_code_unavailable', 'Clerk could not issue a sign-in code. Try again.');
    }
    try { audit('issued'); }
    catch (error) {
      await issuer.revoke(issued.id);
      throw error;
    }
    return { status: 200, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' }, body: {
      code: issued.token, expiresAt: details.expiresAt,
      agencyName: agency.agencyBranding?.get().agencyDisplayName ?? agency.profile.displayName,
      roleLabel: account.label,
    } };
  });
}
