import { AppError } from '../../errors.js';
import { normalizeHostHeader } from '../agencyRouter.js';
import { DEVELOPMENT_SCOPE_COOKIE } from '../developmentPreview.js';

// Destinations come exclusively from exact configured hosts, never a returnTo,
// forwarded host, or agency identifier supplied by the caller.
export function agencyEntryUrl(agency, request) {
  const current = normalizeHostHeader(request.headers.host);
  const local = (host) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
  const hostname = local(current ?? '')
    ? agency.hostnames.find((host) => host.endsWith('.localhost'))
    : (agency.verifiedHostnames ?? []).find((host) => !local(host));
  if (!hostname) return null;
  const port = local(hostname) ? new URL(`http://${request.headers.host}`).port : '';
  return `${local(hostname) ? 'http' : 'https'}://${hostname}${port ? `:${port}` : ''}/`;
}

export function registerEntryRoutes({ publicRoute, agencies, runtimeForRequest, workspacePreferences, platformIdentity,
  readJson, readCookie, sessionCookie, staffAuthMode, platformOwner, platformCookie, personCookie, applicantCookie, staffCookie,
  sharedPreview = () => false, sharedPolicyPublisher = () => false }) {
  publicRoute('GET', '/api/entry', async (_match, request) => {
    const identity = staffAuthMode === 'clerk' ? request.staffClerkId : null;
    const owner = Boolean(platformIdentity(request));
    const runtime = runtimeForRequest();
    const membership = !owner && runtime ? (identity ? runtime.staffAuth.userForClerkId(identity)
      : staffAuthMode === 'local' ? runtime.staffAuth.userForToken(readCookie(request, staffCookie)) : null) : null;
    const partnerMemberships = !owner && identity
      ? runtime?.partnerMemberships?.membershipsForClerkUser(identity) ?? [] : [];
    const residentAccount = Boolean(!owner && identity && runtime?.residentAccounts.account(identity));
    const personSignedIn = Boolean(!owner && runtime?.personAuth.personForToken(readCookie(request, personCookie)));
    const saved = identity && workspacePreferences ? workspacePreferences.get(identity) : null;
    const agency = saved ? agencies.get(saved) : null;
    // Current membership and reachability are rechecked on every read. An owner
    // preference deliberately cannot recreate (or extend) temporary elevation.
    const valid = agency && !owner && agency.staffAuth.userForClerkId(identity);
    const url = valid ? agencyEntryUrl(agency, request) : null;
    if (saved && !valid && !owner) workspacePreferences.forget(identity);
    return { status: 200, body: {
      staffAuthProvider: staffAuthMode, clerkSignedIn: Boolean(identity), isPlatformOwner: owner,
      canPublishSharedPolicy: owner || Boolean(identity && sharedPolicyPublisher(identity)),
      sharedPreview: sharedPreview(request),
      currentAgencyId: runtimeForRequest()?.agencyId ?? null,
      membership: membership ? { role: membership.role, isOwner: Boolean(membership.isOwner) } : null,
      partnerMemberships,
      residentAccount,
      personSignedIn,
      assignedProgramCodes: runtime ? runtime.programAccess.codesFor(membership) : [],
      programs: runtime ? Object.fromEntries(Object.entries(runtime.profile.programs)
        .map(([name, program]) => [name, program.enabled])) : {},
      qcFollowUp: Boolean(runtime && runtime.qcCorrections.canOpen(membership)),
      qcReleaseOperator: Boolean(runtime && runtime.qcReleases.canLink(membership)),
      preferenceStatus: owner ? 'owner_requires_elevation' : saved ? (url ? 'available' : 'unavailable') : 'none',
      resume: url ? {
        agencyId: agency.agencyId,
        displayName: agency.agencyBranding?.get().agencyDisplayName ?? agency.profile.displayName,
        url,
      } : null,
      agencies: [...agencies.values()].map((item) => ({
        agencyId: item.agencyId,
        displayName: item.agencyBranding?.get().agencyDisplayName ?? item.profile.displayName,
        stateCode: item.profile.stateCode,
        url: agencyEntryUrl(item, request),
        previewEntry: sharedPreview(request) && item.profile.environment === 'synthetic',
      })),
    } };
  });
  publicRoute('POST', '/api/workspace/selection', async (_match, request) => {
    const input = await readJson(request);
    const runtime = runtimeForRequest();
    if (!runtime || Object.keys(input).join(',') !== 'agencyId' || input.agencyId !== runtime.agencyId) {
      throw new AppError(400, 'agency_navigation_required', 'Open the configured agency site before saving your agency selection.');
    }
    if (platformIdentity(request)) throw new AppError(403, 'platform_access_required', 'Use the platform console to request explicit, time-limited agency access.');
    if (staffAuthMode !== 'clerk' || !request.staffClerkId) throw new AppError(401, 'sign_in_required', 'Sign in before saving your agency selection.');
    if (!runtime.staffAuth.userForClerkId(request.staffClerkId)) {
      throw new AppError(403, 'staff_access_required', 'This account has no active access here. Ask an agency administrator for an invitation.');
    }
    if (!workspacePreferences) throw new AppError(503, 'preferences_unavailable', 'Your agency selection cannot be saved right now. You can still use your agency site.');
    workspacePreferences.set(request.staffClerkId, runtime.agencyId);
    return { status: 200, body: { saved: true } };
  });
  publicRoute('POST', '/api/entry/signout', async (_match, request) => {
    if (Object.keys(await readJson(request)).length) throw new AppError(400, 'invalid_value', 'No fields are needed to sign out.');
    const runtime = runtimeForRequest();
    // Revoke host-local sessions as well as clearing cookies, before changing
    // Clerk identities. Never restore another account's applicant/person session.
    runtime?.staffAuth.signOut(readCookie(request, staffCookie));
    runtime?.personAuth.signOut(readCookie(request, personCookie));
    runtime?.applicantAuth.signOut(readCookie(request, applicantCookie));
    if (platformIdentity(request)) platformOwner.end(request.staffClerkId, readCookie(request, platformCookie),
      normalizeHostHeader(request.headers.host), agencies);
    return { status: 200, body: { signedOut: true }, headers: { 'set-cookie':
      [staffCookie, personCookie, applicantCookie, platformCookie,
        ...(sharedPreview(request) ? [DEVELOPMENT_SCOPE_COOKIE] : [])].map((name) => sessionCookie('', 0, name)) } };
  });
}
