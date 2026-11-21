import { AppError } from '../errors.js';
import { DEVELOPMENT_ACCOUNT_ROLES, DEVELOPMENT_RESIDENTS, developmentAccount, developmentResidentAccount } from '../seed/developmentAccounts.js';

async function lookup(getUser, clerkId) {
  try {
    return await getUser(clerkId);
  } catch {
    throw new AppError(503, 'vita_identity_unavailable', 'The test account could not be verified. Try again.');
  }
}

function validMarker(user, marker, clerkId, tenantId, candidates) {
  return user?.id === clerkId && !user.banned && !user.locked && marker?.version === 1
    && marker.agencyId === tenantId && candidates.some(({ kind }) => kind === marker.kind);
}

function verifiedAccount(user, expected) {
  return user.externalId === expected.externalId && user.emailAddresses?.some(
    ({ emailAddress, verification }) => emailAddress === expected.email && verification?.status === 'verified',
  );
}

export function createVitaTestIdentityCheck(getUser) {
  return async (clerkId, tenantId) => {
    const user = await lookup(getUser, clerkId);
    const marker = user?.privateMetadata?.jawnDevelopmentResident;
    return Boolean(validMarker(user, marker, clerkId, tenantId, DEVELOPMENT_RESIDENTS)
      && verifiedAccount(user, developmentResidentAccount(tenantId, marker.kind)));
  };
}

const practiceRoles = Object.freeze({ caseworker: 'preparer', administrator: 'reviewer', 'agency-owner': 'coordinator' });

export function createVitaTestStaffRoleCheck(getUser) {
  return async (clerkId, tenantId, member) => {
    if (!member || member.mustChangePassword) return null;
    const user = await lookup(getUser, clerkId);
    const marker = user?.privateMetadata?.jawnDevelopment;
    if (!validMarker(user, marker, clerkId, tenantId, DEVELOPMENT_ACCOUNT_ROLES)) return null;
    const expected = developmentAccount(tenantId, marker.kind);
    if (member.username !== expected.username || member.role !== expected.role
      || member.isOwner !== (marker.kind === 'agency-owner') || !verifiedAccount(user, expected)) return null;
    return practiceRoles[marker.kind];
  };
}
