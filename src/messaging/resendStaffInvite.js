import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';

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

function validSender(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  try {
    normalizeStaffInviteEmail(value);
    return true;
  } catch {
    return false;
  }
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

export function createResendStaffInviteSender({
  apiKey = process.env.RESEND_API_KEY,
  from = process.env.STAFF_INVITE_FROM,
  fetchImpl = globalThis.fetch,
} = {}) {
  const sender = async ({ email, code, expiresAt, accessUrl, branding }) => {
    const recipient = normalizeStaffInviteEmail(email);
    if (!sender.configured) {
      throw new AppError(503, 'staff_invites_unavailable', 'Staff invitations are unavailable until the Resend key and verified sender address are configured.');
    }
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)
      || typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt))
      || typeof accessUrl !== 'string' || !/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?\/staff-access$/.test(accessUrl)) {
      throw new AppError(400, 'invalid_invitation', 'The staff invitation could not be prepared.');
    }

    const presentation = staffInvitePresentation(branding);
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
        body: JSON.stringify({
          from,
          to: recipient,
          subject: presentation.subject,
          text,
        }),
      });
      if (!response?.ok) {
        throw new AppError(502, 'staff_invite_delivery_failed', 'Resend did not accept the staff invitation.');
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(502, 'staff_invite_delivery_failed', 'The staff invitation could not be sent. Verify the sender configuration and retry.');
    }
  };

  sender.configured = Boolean(apiKey && validSender(from) && typeof fetchImpl === 'function');
  return sender;
}
