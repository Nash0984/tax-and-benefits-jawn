import { AppError } from '../../errors.js';
import { normalizePartnerInvitationEmail } from '../../partners/partnerMembershipService.js';
import { requireHttpsForExternalHost } from '../httpHelpers.js';

const AGENCY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;

function verifiedRecordPartner(input) {
  const record = input?.record;
  if (!record || typeof record !== 'object' || Array.isArray(record)
    || typeof record.partnerId !== 'string' || !/^[A-Za-z0-9-]{3,64}$/.test(record.partnerId)) {
    throw new AppError(400, 'invalid_partner_record', 'The signed record must name a registered partner organization.');
  }
  return record;
}

export function registerPartnerMembershipRoutes({
  publicRoute, accountRoute, adminRoute, agencies, runtimeForRequest, readJson,
  getVerifiedClerkEmail, limitInvitation, limitClaim, limitSubmission, clock = () => new Date(),
  trustProxy = false,
}) {
  const currentRuntime = () => runtimeForRequest();

  publicRoute('GET', '/api/partner/session', async (_match, request) => {
    const runtime = currentRuntime();
    const clerkUserId = request.staffClerkId ?? null;
    const branding = runtime?.agencyBranding?.get() ?? null;
    const partnerMemberships = runtime?.partnerMemberships?.membershipsForClerkUser(clerkUserId) ?? [];
    return {
      status: 200,
      body: {
        clerkSignedIn: Boolean(clerkUserId),
        partnerSignedIn: Boolean(clerkUserId && partnerMemberships.length > 0),
        agencyId: runtime?.agencyId ?? null,
        agencyName: branding?.agencyDisplayName ?? runtime?.profile?.displayName ?? null,
        branding,
        partnerMemberships,
      },
    };
  });

  adminRoute('GET', '/api/admin/partners/([A-Za-z0-9-]+)/members', async (match) => {
    const runtime = currentRuntime();
    if (!runtime?.partners || !runtime.partnerMemberships) {
      throw new AppError(403, 'partner_services_unavailable', 'Partner services are not enabled for this agency.');
    }
    return { status: 200, body: runtime.partnerMemberships.listPartnerMembers(match[1]) };
  });

  adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/invitations', async (match, request, user) => {
    const runtime = currentRuntime();
    if (!runtime?.partners || !runtime.partnerMemberships) {
      throw new AppError(403, 'partner_services_unavailable', 'Partner services are not enabled for this agency.');
    }
    const input = await readJson(request);
    if (Object.keys(input).sort().join(',') !== 'identityVerified,inviteEmail'
      || input.identityVerified !== true) {
      throw new AppError(400, 'invalid_partner_invitation', 'Provide a partner staff email and confirm that you verified the intended recipient.');
    }
    const email = normalizePartnerInvitationEmail(input.inviteEmail);
    await limitInvitation(request, `partner:${user.id}`, email);
    const invitation = runtime.partnerMemberships.issueInvitation({
      partnerId: match[1],
      email,
      identityVerified: input.identityVerified,
      actor: `staff:${user.id}`,
    });
    return { status: 201, body: { ...invitation, agencyId: runtime.agencyId } };
  });

  adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/invitations/([0-9a-f-]{36})/cancel', async (match, request, user) => {
    if (Object.keys(await readJson(request)).length) {
      throw new AppError(400, 'invalid_value', 'No fields are needed to cancel an invitation.');
    }
    const runtime = currentRuntime();
    const result = runtime?.partnerMemberships?.cancelInvitation(match[1], match[2], `staff:${user.id}`);
    if (!result) throw new AppError(403, 'partner_services_unavailable', 'Partner services are not enabled for this agency.');
    return { status: 200, body: result };
  });

  adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/members/([0-9a-f-]{36})/status', async (match, request, user) => {
    const input = await readJson(request);
    if (Object.keys(input).join(',') !== 'status') {
      throw new AppError(400, 'invalid_value', 'Provide only the partner staff account status.');
    }
    const runtime = currentRuntime();
    const result = runtime?.partnerMemberships?.setMemberStatus(match[1], match[2], input.status, `staff:${user.id}`);
    if (!result) throw new AppError(403, 'partner_services_unavailable', 'Partner services are not enabled for this agency.');
    return { status: 200, body: result };
  });

  accountRoute('POST', '/api/partner/invitations/claim', async (_match, request) => {
    const input = await readJson(request);
    if (Object.keys(input).sort().join(',') !== 'agencyId,code,displayName'
      || typeof input.agencyId !== 'string' || !AGENCY_ID_PATTERN.test(input.agencyId)) {
      throw new AppError(400, 'invalid_partner_invitation', 'Open the invitation for the agency that issued it and enter its code.');
    }
    const agency = agencies.get(input.agencyId);
    if (!agency?.partnerMemberships || !agency.partners) {
      throw new AppError(401, 'invalid_partner_invitation', 'That partner invitation is invalid or expired.');
    }
    if (typeof getVerifiedClerkEmail !== 'function') {
      throw new AppError(503, 'identity_verification_unavailable', 'Verified account email is temporarily unavailable.');
    }
    let email;
    try {
      email = await getVerifiedClerkEmail(request.staffClerkId);
    } catch {
      throw new AppError(503, 'identity_verification_unavailable', 'Verified account email is temporarily unavailable.');
    }
    if (!email) throw new AppError(403, 'verified_email_required', 'Sign in with the verified email address that received this partner invitation.');
    await limitClaim(request);

    const result = agency.partnerMemberships.claimInvitation({
      code: input.code,
      email,
      displayName: input.displayName,
      clerkUserId: request.staffClerkId,
    });
    return { status: 200, body: { ...result, agencyId: agency.agencyId } };
  });

  accountRoute('POST', '/api/partner/portal/records', async (_match, request) => {
    requireHttpsForExternalHost(request, trustProxy);
    await limitSubmission(request);
    const runtime = currentRuntime();
    if (!runtime?.partners || !runtime.partnerMemberships) {
      throw new AppError(403, 'partner_services_unavailable', 'Partner services are not enabled for this agency.');
    }
    const input = await readJson(request);
    const record = verifiedRecordPartner(input);
    if (!runtime.partnerMemberships.hasMembership(request.staffClerkId, record.partnerId)) {
      throw new AppError(403, 'partner_membership_required', 'Your account is not authorized for this partner organization.');
    }
    const result = runtime.partners.submitRecord(input, `partner_member:${request.staffClerkId}`);
    return { status: 201, body: result };
  });

  accountRoute('POST', '/api/partner/portal/program-evidence', async (_match, request) => {
    requireHttpsForExternalHost(request, trustProxy);
    await limitSubmission(request);
    const runtime = currentRuntime();
    if (!runtime?.programCases || !runtime.partnerMemberships) {
      throw new AppError(403, 'partner_services_unavailable', 'Partner services are not enabled for this agency.');
    }
    const input = await readJson(request);
    const record = verifiedRecordPartner(input);
    if (!runtime.partnerMemberships.hasMembership(request.staffClerkId, record.partnerId)) {
      throw new AppError(403, 'partner_membership_required', 'Your account is not authorized for this partner organization.');
    }
    const result = runtime.programCases.submitPartnerEvidence(input, `partner_member:${request.staffClerkId}`);
    return { status: 201, body: result };
  });
}
