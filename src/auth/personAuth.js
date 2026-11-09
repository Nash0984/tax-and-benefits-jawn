// Sign-in for a person who manages their own consent. A staff member issues a one-time access code after checking who the
// person is (in an office or on a call). The person trades the code for a short session. Codes and session tokens are
// stored only as SHA-256 hashes, so a copy of the database cannot be used to sign in.
import { createHash, randomBytes } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';

export const CODE_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const PERSON_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const PERSON_ABSOLUTE_TIMEOUT_MS = 60 * 60 * 1000;
export const PERSON_MAXIMUM_FAILED_ATTEMPTS = 5;
export const PERSON_LOCK_MS = 15 * 60 * 1000;

const ID_PATTERN = /^[A-Za-z0-9-]{3,64}$/;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0, O, 1, I or L
const GENERIC_FAILURE = 'The person ID or the access code is wrong, or it has expired or been used. If you tried several times, wait 15 minutes.';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const reject = (status, code, message) => new AppError(status, code, message);

// Twelve characters in groups of four, about 60 bits. Spaces, dashes and lower case are ignored when the person types it.
export function generateAccessCode() {
  const letters = Array.from(randomBytes(12), (byte) => ALPHABET.charAt(byte % ALPHABET.length));
  return [letters.slice(0, 4), letters.slice(4, 8), letters.slice(8, 12)].map((group) => group.join('')).join('-');
}

export const normalizeCode = (text) => String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);

export function createPersonAuth({ db, clock = () => new Date() }) {
  const now = () => clock().toISOString();

  // Staff issue a code for one person. An earlier unused code for the same person stops working. The code is returned once.
  function issueCode(personId, actor) {
    if (typeof personId !== 'string' || !ID_PATTERN.test(personId)) throw reject(400, 'invalid_value', 'Person ID must be 3 to 64 letters, digits or dashes.');
    const code = generateAccessCode();
    return withTransaction(db, () => {
      const at = now();
      const expiresAt = new Date(clock().getTime() + CODE_LIFETIME_MS).toISOString();
      db.prepare('UPDATE person_codes SET used_at = ? WHERE person_id = ? AND used_at IS NULL').run(at, personId);
      db.prepare('INSERT INTO person_codes (person_id, code_hash, issued_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(personId, sha256(normalizeCode(code)), actor, at, expiresAt);
      appendAudit(db, { actor, event: 'person.code_issued', details: { personId, expiresAt }, at });
      return { personId, code, expiresAt };
    });
  }

  function signIn(personId, code) {
    const id = typeof personId === 'string' ? personId.trim().slice(0, 64) : '';
    const at = now();
    const access = db.prepare('SELECT * FROM person_access WHERE person_id = ?').get(id);
    const locked = Boolean(access?.locked_until && access.locked_until > at);
    const row = locked || !ID_PATTERN.test(id)
      ? undefined
      : db.prepare('SELECT * FROM person_codes WHERE person_id = ? AND code_hash = ? AND used_at IS NULL AND expires_at > ?').get(id, sha256(normalizeCode(code)), at);
    if (!row) {
      // Saved first and thrown after, because an error inside the transaction would undo the count and the log entry.
      withTransaction(db, () => {
        if (ID_PATTERN.test(id) && !locked) {
          const failures = (access?.failed_attempts ?? 0) + 1;
          const lockUntil = failures >= PERSON_MAXIMUM_FAILED_ATTEMPTS ? new Date(clock().getTime() + PERSON_LOCK_MS).toISOString() : null;
          db.prepare('INSERT INTO person_access (person_id, failed_attempts, locked_until) VALUES (?, ?, ?) ON CONFLICT (person_id) DO UPDATE SET failed_attempts = excluded.failed_attempts, locked_until = excluded.locked_until')
            .run(id, lockUntil ? 0 : failures, lockUntil);
        }
        appendAudit(db, { actor: 'anonymous', event: 'person.sign_in_failed', details: { personId: id.slice(0, 64), locked }, at });
      });
      throw reject(401, 'sign_in_failed', GENERIC_FAILURE);
    }
    return withTransaction(db, () => {
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + PERSON_ABSOLUTE_TIMEOUT_MS).toISOString();
      db.prepare('UPDATE person_codes SET used_at = ? WHERE id = ?').run(at, row.id);
      db.prepare('DELETE FROM person_access WHERE person_id = ?').run(id);
      db.prepare('INSERT INTO person_sessions (token_hash, person_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(sha256(token), id, at, at, expiresAt);
      appendAudit(db, { actor: `person:${id}`, event: 'person.signed_in', details: { personId: id }, at });
      return { token, personId: id, expiresAt };
    });
  }

  // Returns { personId } for a cookie token, or null. A session ends after 15 idle minutes or one hour in all.
  function personForToken(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const hash = sha256(token);
    const session = db.prepare('SELECT * FROM person_sessions WHERE token_hash = ?').get(hash);
    if (!session) return null;
    if (session.expires_at <= now() || new Date(session.last_seen_at).getTime() + PERSON_IDLE_TIMEOUT_MS <= clock().getTime()) {
      db.prepare('DELETE FROM person_sessions WHERE token_hash = ?').run(hash);
      return null;
    }
    db.prepare('UPDATE person_sessions SET last_seen_at = ? WHERE token_hash = ?').run(now(), hash);
    return { personId: session.person_id };
  }

  function signOut(token, person) {
    if (typeof token !== 'string') return;
    db.prepare('DELETE FROM person_sessions WHERE token_hash = ?').run(sha256(token));
    if (person) appendAudit(db, { actor: `person:${person.personId}`, event: 'person.signed_out', details: { personId: person.personId }, at: now() });
  }

  return { issueCode, signIn, personForToken, signOut };
}
