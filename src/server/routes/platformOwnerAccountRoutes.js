import { AppError } from '../../errors.js';

export function registerPlatformOwnerAccountRoutes({
  publicRoute,
  getPlatformOwner,
  identityDirectory,
  readJson,
  limitSignIn,
}) {
  async function requireInitialOwner(request) {
    if (!request.staffClerkId) {
      throw new AppError(401, 'sign_in_required', 'Sign in with your platform-owner account to continue.');
    }
    return getPlatformOwner().requireInitialOwner(request.staffClerkId);
  }

  publicRoute('GET', '/api/platform/owners', async (_match, request) => {
    await limitSignIn(request);
    await requireInitialOwner(request);
    const { owners, maximumOwners } = await getPlatformOwner().listOwners(request.staffClerkId);
    const identities = await identityDirectory.findByIds(owners.map((owner) => owner.clerkUserId));
    const identityById = new Map(identities.map((identity) => [identity.id, identity]));
    return {
      status: 200,
      body: {
        owners: owners.map(({ clerkUserId, ...owner }) => {
          const identity = identityById.get(clerkUserId);
          return {
            ...owner,
            identity: identity ? {
              displayName: identity.displayName,
              primaryContact: identity.primaryContact,
              banned: identity.banned,
              locked: identity.locked,
            } : null,
          };
        }),
        maximumOwners,
      },
    };
  });

  publicRoute('GET', '/api/platform/owners/candidates', async (_match, request) => {
    await limitSignIn(request);
    await requireInitialOwner(request);
    const url = new URL(request.url, 'https://platform.internal');
    if ([...url.searchParams.keys()].some((key) => key !== 'q')
      || url.searchParams.getAll('q').length !== 1) {
      throw new AppError(400, 'invalid_identity_search', 'Provide one identity search term.');
    }
    const query = url.searchParams.get('q');
    const existing = (await getPlatformOwner().listOwners(request.staffClerkId)).owners.map((owner) => owner.clerkUserId);
    return { status: 200, body: await identityDirectory.search(query, existing) };
  });

  publicRoute('POST', '/api/platform/owners', async (_match, request) => {
    await limitSignIn(request);
    await requireInitialOwner(request);
    const input = await readJson(request);
    if (!input || Array.isArray(input) || typeof input !== 'object'
      || Object.keys(input).join(',') !== 'clerkUserId') {
      throw new AppError(400, 'invalid_platform_input', 'Provide only the selected Clerk identity.');
    }
    const identity = await identityDirectory.requireExistingUser(input?.clerkUserId);
    const result = await getPlatformOwner().addOwner({ clerkUserId: identity.id }, request.staffClerkId);
    return { status: 201, body: { granted: true, ownerCount: result.owners.length } };
  });

  publicRoute('DELETE', '/api/platform/owners/([0-9a-f-]{36})', async (match, request) => {
    await limitSignIn(request);
    await requireInitialOwner(request);
    return {
      status: 200,
      body: await getPlatformOwner().removeOwner(match[1], request.staffClerkId),
    };
  });
}
