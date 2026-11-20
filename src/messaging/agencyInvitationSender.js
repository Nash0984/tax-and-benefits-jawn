import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';

const DOMAIN_LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
export const MAIL_DOMAIN = new RegExp(`^${DOMAIN_LABEL}(?:\\.${DOMAIN_LABEL})+$`, 'i');
const SENDER_FIELDS = ['displayName', 'fromEmail', 'replyTo'];
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
// These are the product and platform identities, not agency sender identities.
const PLATFORM_BRAND = /(?:jawn|applied[\s._-]*policy[\s._-]*systems|resend\.(?:com|dev))/iu;

export function mailDomain(email) {
  return email.slice(email.lastIndexOf('@') + 1);
}

function senderEmail(value) {
  if (typeof value === 'string' && !CONTROL.test(value)) {
    const email = value.trim();
    const [local, domain, extra] = email.split('@');
    if (extra === undefined && email.length <= 254 && local.length <= 64
      && /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(local)
      && domain && MAIL_DOMAIN.test(domain)) return `${local}@${domain.toLowerCase()}`;
  }
  throw new AppError(400, 'invalid_invitation_sender', 'Enter a single email address in each address field.');
}

export function normalizeInvitationSender(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).length !== SENDER_FIELDS.length
    || !SENDER_FIELDS.every((key) => Object.hasOwn(input, key))) {
    throw new AppError(400, 'invalid_invitation_sender', 'Provide a sender name, From address, and Reply-to address.');
  }
  if (typeof input.displayName !== 'string' || !input.displayName.trim()
    || input.displayName.length > 100 || CONTROL.test(input.displayName)) {
    throw new AppError(400, 'invalid_invitation_sender', 'Enter a sender display name from 1 to 100 characters.');
  }
  return { displayName: input.displayName.trim(), fromEmail: senderEmail(input.fromEmail), replyTo: senderEmail(input.replyTo) };
}

export function senderMatchesBrand(identity, branding) {
  return Boolean(branding) && (branding.mode !== 'white' || !SENDER_FIELDS.some((field) => PLATFORM_BRAND.test(identity[field])));
}

export function createAgencyInvitationSender({ db, agencyId, clock }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agency_invitation_sender (
      agency_id TEXT PRIMARY KEY,
      version INTEGER NOT NULL CHECK (version >= 1),
      display_name TEXT NOT NULL,
      from_email TEXT NOT NULL,
      reply_to TEXT NOT NULL,
      approved_by INTEGER REFERENCES staff_users(id),
      approved_at TEXT,
      CHECK ((approved_by IS NULL) = (approved_at IS NULL))
    )
  `);
  const select = db.prepare('SELECT * FROM agency_invitation_sender WHERE agency_id = ?');
  const read = () => {
    const row = select.get(agencyId);
    return row ? {
      version: row.version,
      identity: { displayName: row.display_name, fromEmail: row.from_email, replyTo: row.reply_to },
      approved: row.approved_at !== null,
    } : { version: 0, identity: null, approved: false };
  };
  function change(expectedVersion, actor, action, write) {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      throw new AppError(400, 'invalid_invitation_sender', 'Reload the invitation sender before changing it.');
    }
    return withTransaction(db, () => {
      const current = read();
      if (current.version !== expectedVersion) {
        throw new AppError(409, 'invitation_sender_changed', 'The invitation sender changed. Reload before making changes.');
      }
      if (!verifyAuditLog(db).ok) {
        throw new AppError(503, 'agency_audit_unavailable', 'Sender changes are paused until this agency’s audit history can be verified.');
      }
      const version = current.version + 1;
      const at = clock().toISOString();
      if (write(current, version, at)) {
        appendAudit(db, { actor: `staff:${actor.id}`, event: `agency.invitation_sender.${action}`, details: { agencyId, version }, at });
      }
      return read();
    });
  }
  function save(expectedVersion, actor, identity) {
    return change(expectedVersion, actor, 'saved', (current, version) => {
      if (JSON.stringify(current.identity) === JSON.stringify(identity)) return false;
      db.prepare(`INSERT INTO agency_invitation_sender (agency_id, version, display_name, from_email, reply_to)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(agency_id) DO UPDATE SET version = excluded.version, display_name = excluded.display_name,
          from_email = excluded.from_email, reply_to = excluded.reply_to, approved_by = NULL, approved_at = NULL`)
        .run(agencyId, version, identity.displayName, identity.fromEmail, identity.replyTo);
      return true;
    });
  }
  function decide(expectedVersion, actor, approved) {
    return change(expectedVersion, actor, approved ? 'approved' : 'revoked', (current, version, at) => {
      if (!current.identity) throw new AppError(409, 'invitation_sender_missing', 'Save the sender settings first.');
      if (current.approved === approved) return false;
      db.prepare('UPDATE agency_invitation_sender SET version = ?, approved_by = ?, approved_at = ? WHERE agency_id = ?')
        .run(version, approved ? actor.id : null, approved ? at : null, agencyId);
      return true;
    });
  }
  return Object.freeze({ read, save, decide });
}
