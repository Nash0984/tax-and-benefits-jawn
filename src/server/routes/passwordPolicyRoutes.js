import { AppError } from '../../errors.js';

// GET is public because the sign-in and password-change pages show the current minimum in their hints.
// PUT is for the owner only: the agency owner account, or the initial platform owner working inside the agency.
export function registerPasswordPolicyRoutes({ publicRoute, route, readJson, staffAuth, requirePlatformService, staffAuthMode }) {
  publicRoute('GET', '/api/auth/password-policy', async () => {
    const { minimumLength, maximumLength } = staffAuth.passwordSettings();
    return { status: 200, body: { minimumLength, maximumLength } };
  });

  // Clerk mode refuses local passwords, so a saved value there would change nothing. Refuse it instead.
  function requireLocalPasswords() {
    if (staffAuthMode !== 'local') throw new AppError(409, 'not_applicable', 'Clerk sets the password rule in this deployment.');
  }

  async function ownerActor(request, user) {
    requireLocalPasswords();
    if (user.isPlatformOwner) {
      await requirePlatformService().requireInitialOwner(request.staffClerkId);
      return { label: 'Platform owner', reference: `platform-owner:${user.platformOwnerId}` };
    }
    if (user.isOwner === true) return { label: user.displayName, reference: `staff:${user.id}` };
    throw new AppError(403, 'owner_required', 'Only the owner can change the minimum password length.');
  }

  route('GET', '/api/admin/settings/password-minimum-length', async (_match, request, user) => {
    await ownerActor(request, user);
    return { status: 200, body: staffAuth.passwordSettings() };
  }, 'casework');

  route('PUT', '/api/admin/settings/password-minimum-length', async (_match, request, user) => {
    const actor = await ownerActor(request, user);
    const input = await readJson(request);
    if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).join(',') !== 'minimumLength') {
      throw new AppError(400, 'invalid_value', 'Provide only the minimum password length.');
    }
    return { status: 200, body: staffAuth.setPasswordMinimumLength(input.minimumLength, actor) };
  }, 'casework');
}
