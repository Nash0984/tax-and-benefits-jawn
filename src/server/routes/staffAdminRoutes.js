import { createHash } from 'node:crypto';
import { AppError } from '../../errors.js';
import { ABSOLUTE_TIMEOUT_MS } from '../../auth/staffAuth.js';
import { readStaffAccessHistory } from '../../audit/staffAccessHistory.js';
import { normalizeStaffInviteEmail, staffAccessUrlForRequest } from '../../messaging/resendStaffInvite.js';
import { invitationSenderStatus, registerStaffInvitationSenderRoutes, verifyInvitationSenderDomain } from './staffInvitationSenderRoutes.js';
import { registerPasswordPolicyRoutes } from './passwordPolicyRoutes.js';
import { readCookie, SESSION_COOKIE, sessionCookie } from '../httpHelpers.js';

export function registerStaffAdminRoutes({
  publicRoute,
  route,
  adminRoute,
  authorize,
  currentRuntime,
  dbForRequest,
  staffAuth,
  staffAuthMode,
  requirePlatformService,
  readJson,
  limitRequest,
  signIns,
  staffInvitations,
  staffInvitationRecipients,
  trustedHostnames,
  sendStaffInvite,
  canApproveInvitationSender,
  getVerifiedClerkEmail,
}) {
  const logStaffInvite = (event, request, staffUserId) => {
    const level = event.endsWith('failed') ? 'error' : 'info';
    try {
      console[level](JSON.stringify({
        level,
        event,
        requestId: request.requestId,
        agencyId: currentRuntime().agencyId,
        staffUserId,
      }));
    } catch {
      // Logging must never change invitation delivery or access state.
    }
  };

  publicRoute('POST', '/api/auth/signin', async (_match, request) => {
    if (staffAuthMode === 'clerk') throw new AppError(410, 'use_clerk', 'Use Clerk sign-in. Local staff passwords are no longer accepted.');
    await limitRequest(signIns, request);
    const { username, password } = await readJson(request);
    const result = staffAuth.signIn(username, password);
    return { status: 200, body: { user: result.user }, headers: { 'set-cookie': sessionCookie(result.token, Math.floor(ABSOLUTE_TIMEOUT_MS / 1000)) } };
  });

  publicRoute('POST', '/api/auth/setup-owner', async (_match, request) => {
    if (staffAuthMode === 'clerk') throw new AppError(410, 'use_clerk', 'Agency owner setup is not available through this endpoint.');
    await limitRequest(signIns, request);
    const input = await readJson(request);
    const { user } = staffAuth.completeOwnerSetup(input);
    const result = staffAuth.signIn(user.username, input.password);
    return { status: 201, body: { user: result.user }, headers: { 'set-cookie': sessionCookie(result.token, Math.floor(ABSOLUTE_TIMEOUT_MS / 1000)) } };
  });

  publicRoute('POST', '/api/staff/link', async (_match, request) => {
    if (staffAuthMode !== 'clerk' || !request.staffClerkId) throw new AppError(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    await limitRequest(signIns, request);
    const input = await readJson(request);
    if (!input || Object.keys(input).join(',') !== 'code' || typeof input.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.code)) {
      throw new AppError(401, 'invalid_staff_link', 'The link code is invalid or expired.');
    }
    if (typeof getVerifiedClerkEmail !== 'function') throw new AppError(503, 'identity_verification_unavailable', 'Staff invitation verification is temporarily unavailable.');
    let email;
    try {
      email = await getVerifiedClerkEmail(request.staffClerkId);
    } catch {
      throw new AppError(503, 'identity_verification_unavailable', 'Staff invitation verification is temporarily unavailable.');
    }
    return { status: 200, body: staffAuth.linkClerkAccount(input, request.staffClerkId, email) };
  });

  publicRoute('POST', '/api/staff/claim-owner', async (_match, request) => {
    if (staffAuthMode !== 'clerk' || !request.staffClerkId) throw new AppError(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    await limitRequest(signIns, request);
    return { status: 201, body: staffAuth.completeClerkOwnerSetup(await readJson(request), request.staffClerkId) };
  });

  route('POST', '/api/auth/signout', async (_match, request, user) => {
    staffAuth.signOut(readCookie(request, SESSION_COOKIE), user);
    return { status: 200, body: { signedOut: true }, headers: { 'set-cookie': sessionCookie('', 0) } };
  }, 'passwordChange');

  route('POST', '/api/auth/password', async (_match, request, user) => ({
    status: 200,
    body: staffAuth.changePassword(user, await readJson(request)),
  }), 'passwordChange');

  registerPasswordPolicyRoutes({ publicRoute, route, readJson, staffAuth, requirePlatformService, staffAuthMode });

  function assignablePrograms() {
    const runtime = currentRuntime();
    const choices = new Set(runtime.programCases.programCodes());
    if (runtime.profile.programs.SNAP.enabled) choices.add('SNAP');
    for (const { programCode } of runtime.db.prepare('SELECT DISTINCT UPPER(program_code) AS programCode FROM program_cases WHERE agency_id=?')
      .all(runtime.agencyId)) choices.add(programCode);
    return [...choices].sort();
  }

  adminRoute('GET', '/api/admin/staff', async () => ({
    status: 200,
    body: {
      staff: staffAuth.listUsers().map((account) => ({
        ...account, programCodes: currentRuntime().programAccess.assignmentsFor(account.id),
      })),
      assignablePrograms: assignablePrograms(),
    },
  }));

  adminRoute('PATCH', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/program-access', async (match, request) => {
    const input = await readJson(request);
    const actor = await authorize('admin', request);
    return { status: 200, body: currentRuntime().programAccess.change(match[1], input, actor, assignablePrograms()) };
  });

  registerStaffInvitationSenderRoutes({
    adminRoute, authorize, readJson, currentRuntime, sendStaffInvite, canApproveInvitationSender, staffAuthMode,
  });

  function staffInvitationContext(request) {
    const runtime = currentRuntime();
    const { identity, branding, configuration, version } = invitationSenderStatus(runtime, sendStaffInvite);
    if (typeof sendStaffInvite !== 'function' || configuration !== 'ready') {
      throw new AppError(503, 'staff_invites_unavailable', 'Staff invitations are paused until this agency has a configured and approved invitation sender.');
    }
    return {
      agencyId: runtime.agencyId, identity, branding, version,
      accessUrl: staffAccessUrlForRequest(request, trustedHostnames, sendStaffInvite.testOnlyAllowLocalHosts === true),
    };
  }

  async function verifiedStaffInvitationContext(request) {
    const before = staffInvitationContext(request);
    await verifyInvitationSenderDomain(sendStaffInvite, before.agencyId, before.identity);
    await authorize('admin', request);
    const after = staffInvitationContext(request);
    if (after.version !== before.version || after.branding.version !== before.branding.version) {
      throw new AppError(409, 'invitation_sender_changed', 'The agency sender or branding changed. Retry the invitation.');
    }
    const { version, ...invitation } = after;
    return invitation;
  }

  adminRoute('GET', '/api/admin/agency-branding', async () => ({
    status: 200, body: currentRuntime().agencyBranding.get(),
  }));

  adminRoute('GET', '/api/admin/agency-branding/history', async () => ({
    status: 200, body: { versions: currentRuntime().agencyBranding.history() },
  }));

  adminRoute('PUT', '/api/admin/agency-branding', async (_match, request) => {
    const input = await readJson(request);
    const user = await authorize('admin', request, null, '/api/admin/agency-branding');
    return { status: 200, body: currentRuntime().agencyBranding.update(input, `staff:${user.id}`) };
  });

  adminRoute('POST', '/api/admin/agency-branding/restore', async (_match, request) => {
    const input = await readJson(request);
    const user = await authorize('admin', request, null, '/api/admin/agency-branding/restore');
    return { status: 200, body: currentRuntime().agencyBranding.restore(input, `staff:${user.id}`) };
  });

  adminRoute('GET', '/api/admin/staff/history', async (_match, request) => {
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    if (query.getAll('before').length > 1) throw new AppError(400, 'invalid_value', 'Choose a valid history page.');
    return { status: 200, body: readStaffAccessHistory(dbForRequest, query.get('before')) };
  });

  adminRoute('POST', '/api/admin/staff', async (_match, request) => {
    const input = await readJson(request);
    const user = await authorize('admin', request);
    if (staffAuthMode === 'clerk') {
      if (Object.keys(input).sort().join(',') !== 'displayName,identityVerified,inviteEmail,role,username' || input.identityVerified !== true) {
        throw new AppError(400, 'invalid_value', 'Provide username, display name, role, staff email, and confirmation that you verified the intended recipient.');
      }
      const email = normalizeStaffInviteEmail(input.inviteEmail);
      const recipientKey = createHash('sha256').update(email).digest('hex');
      await limitRequest(staffInvitations, request, String(user.id));
      await limitRequest(staffInvitationRecipients, request, recipientKey);
      const invitation = await verifiedStaffInvitationContext(request);
      const actor = `staff:${user.id}`;
      const created = staffAuth.createClerkGrant(input, actor);
      try {
        await sendStaffInvite({
          ...invitation,
          email,
          code: created.link.code,
          expiresAt: created.link.expiresAt,
        });
        logStaffInvite('staff.invitation.send_accepted', request, created.user.id);
      } catch (error) {
        logStaffInvite('staff.invitation.delivery_failed', request, created.user.id);
        staffAuth.cancelClerkLink(created.user.username, created.link.code, actor);
        if (error instanceof AppError && error.code === 'staff_invites_unavailable') throw error;
        throw new AppError(502, 'staff_invite_failed', 'The staff account was created, but its invitation could not be sent. Retry from the staff list.');
      }
      return { status: 201, body: { user: created.user, invitation: { expiresAt: created.link.expiresAt, sent: true } } };
    }
    return { status: 201, body: staffAuth.createUser(input, user.displayName) };
  });

  adminRoute('POST', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/invite', async (match, request) => {
    if (staffAuthMode !== 'clerk') throw new AppError(409, 'clerk_required', 'Clerk account linking is not enabled.');
    const input = await readJson(request);
    const user = await authorize('admin', request);
    if (Object.keys(input).sort().join(',') !== 'email,identityVerified' || input.identityVerified !== true) {
      throw new AppError(400, 'invalid_value', 'Provide the staff email and confirm that you verified the intended recipient.');
    }
    const email = normalizeStaffInviteEmail(input.email);
    const recipientKey = createHash('sha256').update(email).digest('hex');
    const actor = `staff:${user.id}`;
    const target = staffAuth.assertClerkLinkTarget(match[1]);
    await limitRequest(staffInvitations, request, String(user.id));
    await limitRequest(staffInvitationRecipients, request, recipientKey);
    const invitation = await verifiedStaffInvitationContext(request);
    let link = null;
    try {
      link = staffAuth.issueClerkLink(match[1], actor, email);
      await sendStaffInvite({
        ...invitation,
        email,
        code: link.code,
        expiresAt: link.expiresAt,
      });
      logStaffInvite('staff.invitation.send_accepted', request, target.staffUserId);
      return { status: 201, body: { sent: true, expiresAt: link.expiresAt } };
    } catch (error) {
      if (error instanceof AppError && ['rate_limited', 'user_not_found', 'staff_already_linked', 'platform_owner_protected'].includes(error.code)) throw error;
      if (link) {
        logStaffInvite('staff.invitation.delivery_failed', request, target.staffUserId);
      }
      if (link) staffAuth.cancelClerkLink(match[1], link.code, actor);
      if (error instanceof AppError && error.code === 'staff_invites_unavailable') throw error;
      throw new AppError(502, 'staff_invite_failed', 'The staff invitation could not be sent. Retry from the staff list.');
    }
  });

  adminRoute('POST', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/details', async (match, request) => {
    const input = await readJson(request);
    // Recheck after reading the body so a revoked administrator cannot submit a delayed write.
    const user = await authorize('admin', request);
    return { status: 200, body: staffAuth.updateUser(match[1], input, `staff:${user.id}`) };
  });

  adminRoute('POST', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/status', async (match, request, user) => {
    const input = await readJson(request);
    if (Object.keys(input).join(',') !== 'disabled' || typeof input.disabled !== 'boolean') {
      throw new AppError(400, 'invalid_value', 'Provide disabled as true or false.');
    }
    return { status: 200, body: staffAuth.setDisabled(match[1], input.disabled, `staff:${user.id}`) };
  });
}
