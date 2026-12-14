import { AppError } from '../../errors.js';
import { normalizeInvitationSender, senderMatchesBrand } from '../../messaging/agencyInvitationSender.js';

const PATH = '/api/admin/staff-invitation-sender';

export function invitationSenderStatus(runtime, sendStaffInvite) {
  const sender = runtime.invitationSender.read();
  const branding = runtime.agencyBranding.get();
  const configuration = !sender.identity ? 'missing'
    : !senderMatchesBrand(sender.identity, branding) ? 'branding_conflict'
      : typeof sendStaffInvite?.verifyDomain !== 'function' || sendStaffInvite.configuredFor?.(runtime.agencyId, sender.identity) !== true ? 'provider_not_configured'
        : !sender.approved ? 'awaiting_approval' : 'ready';
  return { ...sender, configuration, branding };
}

export async function verifyInvitationSenderDomain(sendStaffInvite, agencyId, identity) {
  if (await sendStaffInvite?.verifyDomain?.(agencyId, identity) !== true) {
    throw new AppError(503, 'invitation_sender_domain_unverified', 'Could not confirm that this agency’s sending domain is verified and enabled. Check with email operations before retrying.');
  }
}

export function registerStaffInvitationSenderRoutes({
  adminRoute, authorize, readJson, currentRuntime, sendStaffInvite, canApproveInvitationSender, staffAuthMode,
}) {
  async function authorizeChange(request) {
    const user = await authorize('admin', request);
    if (staffAuthMode !== 'clerk') throw new AppError(409, 'clerk_required', 'Email invitations are not enabled in this environment.');
    if (user.isPlatformOwner) {
      throw new AppError(403, 'agency_staff_required', 'Sign in as an administrator of this agency to change its invitation sender.');
    }
    return user;
  }
  function response(user) {
    const runtime = currentRuntime();
    const { branding, ...status } = invitationSenderStatus(runtime, sendStaffInvite);
    return {
      status: 200,
      body: {
        ...status,
        canEdit: staffAuthMode === 'clerk' && !user.isPlatformOwner,
        canApprove: staffAuthMode === 'clerk' && !user.isPlatformOwner && canApproveInvitationSender(user, runtime.agencyId),
      },
    };
  }
  adminRoute('GET', PATH, async (_match, _request, user) => response(user));
  adminRoute('PUT', PATH, async (_match, request) => {
    const { version, ...fields } = await readJson(request);
    const user = await authorizeChange(request);
    const runtime = currentRuntime();
    const identity = normalizeInvitationSender(fields);
    if (!senderMatchesBrand(identity, runtime.agencyBranding.get())) {
      throw new AppError(400, 'invitation_sender_branding_conflict', 'Use agency-only branding in the sender name and both addresses in fully white-label mode.');
    }
    runtime.invitationSender.save(version, user, identity);
    return response(user);
  });
  adminRoute('POST', `${PATH}/approval`, async (_match, request) => {
    const input = await readJson(request);
    let user = await authorizeChange(request);
    const runtime = currentRuntime();
    if (!canApproveInvitationSender(user, runtime.agencyId)) {
      throw new AppError(403, 'invitation_sender_approval_forbidden', 'You are not authorized to approve or revoke this agency’s sender.');
    }
    const fields = input.approve === true ? 'approve,mailboxConfirmed,version' : 'approve,version';
    if (Object.keys(input).sort().join(',') !== fields || typeof input.approve !== 'boolean'
      || (input.approve && input.mailboxConfirmed !== true)) {
      throw new AppError(400, 'invalid_invitation_sender', 'Provide the current sender version and an approval or revocation decision.');
    }
    if (input.approve) {
      const status = invitationSenderStatus(runtime, sendStaffInvite);
      if (!['awaiting_approval', 'ready'].includes(status.configuration)) {
        throw new AppError(409, 'invitation_sender_not_ready', 'The agency’s sender must match its verified sending domain and branding before it can be approved.');
      }
      if (input.version !== status.version) {
        throw new AppError(409, 'invitation_sender_changed', 'The invitation sender changed. Reload before making changes.');
      }
      await verifyInvitationSenderDomain(sendStaffInvite, runtime.agencyId, status.identity);
      user = await authorizeChange(request);
      if (!canApproveInvitationSender(user, runtime.agencyId)) {
        throw new AppError(403, 'invitation_sender_approval_forbidden', 'You are not authorized to approve this agency’s sender.');
      }
      if (runtime.agencyBranding.get().version !== status.branding.version) {
        throw new AppError(409, 'invitation_sender_changed', 'Agency branding changed. Reload before making changes.');
      }
    }
    runtime.invitationSender.decide(input.version, user, input.approve);
    return response(user);
  });
}
