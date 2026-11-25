import {
  createHash, createHmac, randomBytes, randomUUID, timingSafeEqual,
} from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';

const ID_PATTERN = /^[A-Za-z0-9-]{3,64}$/;
const CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const INVITATION_LIFETIME_MS = 30 * 60 * 1000;

export function normalizePartnerInvitationEmail(value) {
  if (typeof value !== 'string') throw new AppError(400, 'invalid_email', 'Enter a valid partner staff email address.');
  const email = value.trim().toLowerCase();
  const local = "[a-z0-9.!#$%&'*+/=?^_`{|}~-]+";
  const domainLabel = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
  if (email.length > 254 || !new RegExp(`^${local}@${domainLabel}(?:\\.${domainLabel})+$`, 'i').test(email)) {
    throw new AppError(400, 'invalid_email', 'Enter a valid partner staff email address.');
  }
  return email;
}

function equalDigest(left, right) {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createPartnerMembershipService({ db, clock = () => new Date() }) {
  const now = () => clock().toISOString();
  const clearExpiredInvitationEmails = (at = now()) => {
    db.prepare(`UPDATE partner_membership_invitations SET email_hash = ''
      WHERE expires_at <= ? AND claimed_at IS NULL AND cancelled_at IS NULL AND email_hash <> ''`).run(at);
  };
  const requirePartner = (partnerId, { approved = false } = {}) => {
    if (typeof partnerId !== 'string' || !ID_PATTERN.test(partnerId)) {
      throw new AppError(400, 'invalid_partner', 'Choose a registered partner organization.');
    }
    const partner = db.prepare('SELECT id, name, status FROM partners WHERE id = ?').get(partnerId);
    if (!partner) throw new AppError(404, 'partner_not_found', 'That partner organization is not registered.');
    if (approved && partner.status !== 'approved') {
      throw new AppError(403, 'partner_suspended', 'This partner is suspended and cannot use the portal.');
    }
    return partner;
  };
  const codeDigest = (code) => createHash('sha256').update(code).digest('hex');
  const emailDigest = (code, email) => createHmac('sha256', code).update(email).digest('hex');

  function issueInvitation({ partnerId, email, identityVerified, actor }) {
    const partner = requirePartner(partnerId, { approved: true });
    if (identityVerified !== true) {
      throw new AppError(400, 'recipient_not_verified', 'Confirm that you verified this partner staff member and their work email.');
    }
    const normalizedEmail = normalizePartnerInvitationEmail(email);
    const code = randomBytes(32).toString('base64url');
    const at = now();
    const expiresAt = new Date(clock().getTime() + INVITATION_LIFETIME_MS).toISOString();
    const invitationId = randomUUID();
    withTransaction(db, () => {
      db.prepare(`DELETE FROM partner_membership_invitations
        WHERE expires_at <= ? AND claimed_at IS NULL`).run(at);
      db.prepare(`INSERT INTO partner_membership_invitations
        (id, partner_id, code_hash, email_hash, issued_by, issued_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(invitationId, partnerId, codeDigest(code), emailDigest(code, normalizedEmail), actor, at, expiresAt);
      appendAudit(db, {
        actor, event: 'partner.member_invitation_issued',
        details: { invitationId, partnerId, expiresAt }, at,
      });
    });
    return { invitationId, partnerId, partnerName: partner.name, code, expiresAt };
  }

  function claimInvitation({ code, email, displayName, clerkUserId }) {
    clearExpiredInvitationEmails();
    if (typeof code !== 'string' || !CODE_PATTERN.test(code)
      || typeof clerkUserId !== 'string' || !/^user_[A-Za-z0-9]{1,100}$/.test(clerkUserId)) {
      throw new AppError(401, 'invalid_partner_invitation', 'That partner invitation code is invalid or expired.');
    }
    const normalizedEmail = normalizePartnerInvitationEmail(email);
    const memberName = typeof displayName === 'string' ? displayName.trim().replace(/\s+/g, ' ') : '';
    if (!memberName || memberName.length > 100 || /[\u0000-\u001f\u007f]/.test(memberName)) {
      throw new AppError(400, 'invalid_value', 'Enter your name as it should appear to your partner organization.');
    }
    const at = now();
    const result = withTransaction(db, () => {
      const invitation = db.prepare(`SELECT id, partner_id, email_hash, issued_at, expires_at, claimed_at, cancelled_at
        FROM partner_membership_invitations WHERE code_hash = ?`).get(codeDigest(code));
      if (!invitation || invitation.claimed_at || invitation.cancelled_at || invitation.expires_at <= at
        || !equalDigest(invitation.email_hash, emailDigest(code, normalizedEmail))) {
        throw new AppError(401, 'invalid_partner_invitation', 'That partner invitation code is invalid or expired, or it was sent to a different verified email.');
      }
      const partner = requirePartner(invitation.partner_id, { approved: true });
      const existing = db.prepare(`SELECT id, status FROM partner_memberships
        WHERE partner_id = ? AND clerk_user_id = ?`).get(invitation.partner_id, clerkUserId);
      let memberId = existing?.id ?? randomUUID();
      if (existing) {
        db.prepare(`UPDATE partner_memberships SET display_name = ?, status = 'active',
          invited_at = ?, joined_at = ?, disabled_at = NULL, disabled_by = NULL WHERE id = ?`)
          .run(memberName, invitation.issued_at, at, memberId);
      } else {
        db.prepare(`INSERT INTO partner_memberships
          (id, partner_id, clerk_user_id, display_name, status, invited_at, joined_at)
          VALUES (?, ?, ?, ?, 'active', ?, ?)`)
          .run(memberId, invitation.partner_id, clerkUserId, memberName, at, at);
      }
      const claimed = db.prepare(`UPDATE partner_membership_invitations
        SET claimed_at = ?, claimed_by = ?, email_hash = '' WHERE id = ? AND claimed_at IS NULL AND cancelled_at IS NULL`)
        .run(at, clerkUserId, invitation.id);
      if (claimed.changes !== 1) {
        throw new AppError(401, 'invalid_partner_invitation', 'That partner invitation code is invalid or expired.');
      }
      appendAudit(db, {
        actor: `partner_member:${clerkUserId}`, event: 'partner.member_joined',
        details: { invitationId: invitation.id, memberId, partnerId: invitation.partner_id }, at,
      });
      return { memberId, partnerId: invitation.partner_id, partnerName: partner.name };
    });
    return result;
  }

  function cancelInvitation(partnerId, invitationId, actor) {
    requirePartner(partnerId);
    if (typeof invitationId !== 'string' || !/^[0-9a-f-]{36}$/i.test(invitationId)) {
      throw new AppError(400, 'invalid_invitation', 'Choose a valid pending invitation.');
    }
    return withTransaction(db, () => {
      const at = now();
      const result = db.prepare(`UPDATE partner_membership_invitations
        SET cancelled_at = ?, cancelled_by = ?, email_hash = ''
        WHERE id = ? AND partner_id = ? AND claimed_at IS NULL AND cancelled_at IS NULL AND expires_at > ?`)
        .run(at, actor, invitationId, partnerId, at);
      if (!result.changes) throw new AppError(404, 'invitation_not_found', 'That invitation is no longer pending.');
      appendAudit(db, { actor, event: 'partner.member_invitation_cancelled', details: { invitationId, partnerId }, at });
      return { invitationId, partnerId, cancelledAt: at };
    });
  }

  function setMemberStatus(partnerId, memberId, status, actor) {
    requirePartner(partnerId);
    if (!['active', 'disabled'].includes(status)) {
      throw new AppError(400, 'invalid_value', 'Member access must be active or disabled.');
    }
    if (typeof memberId !== 'string' || !/^[0-9a-f-]{36}$/i.test(memberId)) {
      throw new AppError(400, 'invalid_value', 'Choose a valid partner staff account.');
    }
    return withTransaction(db, () => {
      const at = now();
      const result = db.prepare(`UPDATE partner_memberships
        SET status = ?, disabled_at = ?, disabled_by = ?
        WHERE id = ? AND partner_id = ?`)
        .run(status, status === 'disabled' ? at : null, status === 'disabled' ? actor : null, memberId, partnerId);
      if (!result.changes) throw new AppError(404, 'partner_member_not_found', 'That partner staff account is not available.');
      appendAudit(db, { actor, event: `partner.member_${status}`, details: { memberId, partnerId }, at });
      return { memberId, partnerId, status };
    });
  }

  function listPartnerMembers(partnerId) {
    requirePartner(partnerId);
    const at = now();
    clearExpiredInvitationEmails(at);
    return {
      members: db.prepare(`SELECT id, display_name AS displayName, status, invited_at AS invitedAt,
        joined_at AS joinedAt, disabled_at AS disabledAt
        FROM partner_memberships WHERE partner_id = ? ORDER BY joined_at DESC, id`)
        .all(partnerId),
      invitations: db.prepare(`SELECT id, issued_at AS issuedAt, expires_at AS expiresAt
        FROM partner_membership_invitations
        WHERE partner_id = ? AND claimed_at IS NULL AND cancelled_at IS NULL AND expires_at > ?
        ORDER BY issued_at DESC, id`)
        .all(partnerId, at),
    };
  }

  function membershipsForClerkUser(clerkUserId) {
    if (typeof clerkUserId !== 'string' || !clerkUserId) return [];
    return db.prepare(`SELECT m.id AS membershipId, m.display_name AS displayName, m.status,
      p.id AS partnerId, p.name AS partnerName, p.partner_type AS partnerType
      FROM partner_memberships m JOIN partners p ON p.id = m.partner_id
      WHERE m.clerk_user_id = ? AND m.status = 'active' AND p.status = 'approved'
      ORDER BY p.name, p.id`)
      .all(clerkUserId);
  }

  function hasMembership(clerkUserId, partnerId) {
    if (typeof clerkUserId !== 'string' || !clerkUserId || typeof partnerId !== 'string') return false;
    return Boolean(db.prepare(`SELECT 1 FROM partner_memberships m
      JOIN partners p ON p.id = m.partner_id
      WHERE m.clerk_user_id = ? AND m.partner_id = ? AND m.status = 'active' AND p.status = 'approved'`)
      .get(clerkUserId, partnerId));
  }

  function hasAnyMembership(clerkUserId) {
    return typeof clerkUserId === 'string' && Boolean(db.prepare(`SELECT 1 FROM partner_memberships m
      JOIN partners p ON p.id = m.partner_id
      WHERE m.clerk_user_id = ? AND m.status = 'active' AND p.status = 'approved'`).get(clerkUserId));
  }

  return {
    issueInvitation, claimInvitation, cancelInvitation, setMemberStatus, listPartnerMembers,
    membershipsForClerkUser, hasMembership, hasAnyMembership,
  };
}
