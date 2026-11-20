import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';
import { mailDomain, normalizeInvitationSender, senderMatchesBrand } from './agencyInvitationSender.js';
import { parseInvitationDomainBindings } from './invitationDomainBindings.js';
import { createInvitationDomainVerifierClient } from './invitationDomainVerifierClient.js';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const BRAND_MODES = new Set(['jawn', 'cobrand', 'white']);

function staffInvitePresentation(branding) {
  if (!branding || typeof branding !== 'object' || !BRAND_MODES.has(branding.mode)
    || typeof branding.jawnAttribution !== 'boolean'
    || (branding.mode === 'white' && branding.jawnAttribution)) {
    throw new AppError(400, 'invalid_invitation', 'The staff invitation branding is unavailable.');
  }
  const cleanName = (value) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
      throw new AppError(400, 'invalid_invitation', 'The staff invitation branding is unavailable.');
    }
    return value.trim().replace(/\s+/g, ' ');
  };
  const agencyName = cleanName(branding.agencyDisplayName);
  const productName = cleanName(branding.productName);
  const brandName = branding.mode === 'jawn' ? 'JAWN' : agencyName;
  const attribution = branding.jawnAttribution ? 'Powered by JAWN' : '';
  const subject = branding.mode === 'jawn'
    ? `${brandName} · ${productName} staff access invitation for ${agencyName}${attribution ? ` · ${attribution}` : ''}`
    : `${agencyName} · ${productName} staff access invitation${attribution ? ` · ${attribution}` : ''}`;
  const text = [
    `You have been invited to ${agencyName} staff tools for ${productName}.`,
    ...(branding.mode === 'jawn' ? [`${brandName} · ${productName}`] : []),
    ...(attribution ? [attribution] : []),
  ];
  return { subject, text };
}

export function normalizeStaffInviteEmail(value) {
  if (typeof value !== 'string') throw new AppError(400, 'invalid_email', 'Enter a valid staff work email address.');
  const email = value.trim().toLowerCase();
  const local = "[a-z0-9.!#$%&'*+/=?^_`{|}~-]+";
  const domainLabel = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
  if (email.length > 254 || !new RegExp(`^${local}@${domainLabel}(?:\\.${domainLabel})+$`, 'i').test(email)) {
    throw new AppError(400, 'invalid_email', 'Enter a valid staff work email address.');
  }
  return email;
}

export function staffAccessUrlForRequest(request, trustedHostnames, allowLocalForTests = false) {
  const host = String(request?.headers?.host ?? '').toLowerCase();
  let url;
  try {
    const isLocal = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host);
    if (isLocal && allowLocalForTests) return new URL('/staff-access', `http://${host}`).toString();
    url = new URL(`https://${host}`);
  } catch {
    throw new AppError(503, 'staff_invites_unavailable', 'This agency host cannot be used for a staff invitation.');
  }
  if (url.username || url.password || !trustedHostnames.has(url.hostname)
    || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new AppError(503, 'staff_invites_unavailable', 'Staff invitations require the agency’s configured public host.');
  }
  url.pathname = '/staff-access';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function parseResendInvitationBindings(value) {
  if (value === undefined || value === '') return new Map();
  try {
    return parseInvitationDomainBindings(value, { delivery: true });
  } catch {
    throw new Error('RESEND_STAFF_INVITE_SENDERS must bind each agency to a distinct verified domain and domain-restricted sending key.');
  }
}

export function createResendStaffInviteSender({
  bindings = parseResendInvitationBindings(process.env.RESEND_STAFF_INVITE_SENDERS),
  verifyDomain = createInvitationDomainVerifierClient(),
  fetchImpl = globalThis.fetch,
} = {}) {
  const getBinding = (agencyId, identity) => {
    const binding = bindings.get(agencyId);
    return binding?.domain === mailDomain(identity.fromEmail) ? binding : null;
  };
  const hasConfiguredDomains = typeof fetchImpl === 'function' && typeof verifyDomain === 'function' && bindings.size > 0;
  const configured = (agencyId, identity) => hasConfiguredDomains
    && Boolean(getBinding(agencyId, identity));
  async function verify(agencyId, identity) {
    if (!configured(agencyId, identity)) return false;
    const { domain, domainId } = getBinding(agencyId, identity);
    return verifyDomain(agencyId, { domain, domainId });
  }
  const sender = async ({ agencyId, identity, email, code, expiresAt, accessUrl, branding }) => {
    const recipient = normalizeStaffInviteEmail(email);
    const presentation = staffInvitePresentation(branding);
    const fromIdentity = normalizeInvitationSender(identity);
    if (!configured(agencyId, fromIdentity) || !senderMatchesBrand(fromIdentity, branding)) {
      throw new AppError(503, 'staff_invites_unavailable', 'The agency’s invitation sender is not available.');
    }
    const { apiKey } = bindings.get(agencyId);
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)
      || typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt))
      || typeof accessUrl !== 'string' || !/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?\/staff-access$/.test(accessUrl)) {
      throw new AppError(400, 'invalid_invitation', 'The staff invitation could not be prepared.');
    }

    const displayName = fromIdentity.displayName.replace(/["\\]/g, '\\$&');
    const text = [
      ...presentation.text,
      '',
      `Sign in with your own Clerk account, then open ${accessUrl}.`,
      'Enter this one-time staff access code:',
      code,
      '',
      `The code expires at ${expiresAt} and can be used once.`,
      'If you were not expecting this invitation, do not use the code and contact your agency administrator.',
    ].join('\n');
    const idempotencyKey = createHash('sha256').update(code).digest('hex');
    try {
      const response = await fetchImpl(RESEND_EMAILS_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
        body: JSON.stringify({
          from: `"${displayName}" <${fromIdentity.fromEmail}>`,
          reply_to: fromIdentity.replyTo,
          to: recipient,
          subject: presentation.subject,
          text,
        }),
      });
      void response?.body?.cancel().catch(() => {});
      if (!response?.ok) {
        throw new AppError(502, 'staff_invite_delivery_failed', 'Resend did not accept the staff invitation.');
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'staff_invite_delivery_failed', 'The staff invitation could not be sent. Verify the sender configuration and retry.');
    }
  };

  sender.configuredFor = configured;
  sender.verifyDomain = verify;
  sender.hasConfiguredDomains = hasConfiguredDomains;
  return sender;
}
