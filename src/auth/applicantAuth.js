// Applicant credentials are separate from staff and partner-consent credentials.
// Random codes are displayed once to staff; only hashes are persisted.
import { createHash, randomBytes } from 'node:crypto';
import { generateAccessCode } from './personAuth.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';

export const APPLICANT_CODE_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const APPLICANT_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const APPLICANT_ABSOLUTE_TIMEOUT_MS = 60 * 60 * 1000;
export const APPLICANT_LOCK_MS = 15 * 60 * 1000;
export const APPLICANT_MAX_FAILURES = 5;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const FAILURE = 'The application number or access code is incorrect, expired, or already used. After several attempts, wait 15 minutes or contact the agency for a new code.';
const normalizeCode = (value) => typeof value === 'string' && value.length <= 64 && /^[A-Za-z0-9 -]+$/.test(value)
  ? value.toUpperCase().replace(/[ -]/g, '') : '';

export function createApplicantAuth({ db, clock = () => new Date() }) {
  const now = () => clock().toISOString();

  function loadCase(caseId) {
    if (!Number.isSafeInteger(caseId) || caseId < 1) throw new AppError(400, 'invalid_value', 'Choose a valid case.');
    const row = db.prepare('SELECT id, application_number FROM cases WHERE id = ?').get(caseId);
    if (!row) throw new AppError(404, 'case_not_found', 'That case does not exist.');
    return row;
  }

  function invalidate(caseId, at, { clearFailures = true } = {}) {
    db.prepare('UPDATE applicant_codes SET used_at = ?, revoked_at = ? WHERE case_id = ? AND used_at IS NULL').run(at, at, caseId);
    db.prepare('DELETE FROM applicant_sessions WHERE case_id = ?').run(caseId);
    if (clearFailures) db.prepare('DELETE FROM applicant_access WHERE case_id = ?').run(caseId);
    db.prepare("UPDATE code_deliveries SET status = 'cancelled', reason = 'access_revoked' WHERE case_id = ? AND status = 'pending'").run(caseId);
  }

  function issueCodeWithinTransaction(caseId, actor, { lifetimeMs = APPLICANT_CODE_LIFETIME_MS, preserveFailures = true } = {}) {
    const row = loadCase(caseId);
    const code = generateAccessCode();
    if (!Number.isSafeInteger(lifetimeMs) || lifetimeMs < 60_000 || lifetimeMs > APPLICANT_CODE_LIFETIME_MS) {
      throw new TypeError('Invalid applicant code lifetime.');
    }
    const at = now();
    const expiresAt = new Date(clock().getTime() + lifetimeMs).toISOString();
    invalidate(caseId, at, { clearFailures: !preserveFailures });
    db.prepare('INSERT INTO applicant_codes (case_id, code_hash, issued_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(caseId, sha256(normalizeCode(code)), actor, at, expiresAt);
    appendAudit(db, { actor, event: 'applicant.code_issued', caseId, details: { expiresAt }, at });
    return { applicationNumber: row.application_number, code, expiresAt };
  }

  function issueCode(caseId, actor, settings) {
    return withTransaction(db, () => issueCodeWithinTransaction(caseId, actor, settings));
  }

  function revoke(caseId, actor) {
    loadCase(caseId);
    return withTransaction(db, () => {
      const at = now();
      invalidate(caseId, at);
      appendAudit(db, { actor, event: 'applicant.access_revoked', caseId, at });
      return { revoked: true };
    });
  }

  function signIn(applicationNumber, code) {
    const number = typeof applicationNumber === 'string' ? applicationNumber.trim() : '';
    const row = /^[0-9]{3,12}$/.test(number)
      ? db.prepare('SELECT id, application_number FROM cases WHERE application_number = ?').get(number) : null;
    const at = now();
    const access = row ? db.prepare('SELECT * FROM applicant_access WHERE case_id = ?').get(row.id) : null;
    const locked = Boolean(access?.locked_until && access.locked_until > at);
    const normalized = normalizeCode(code);
    const credential = row && !locked && normalized.length === 12
      ? db.prepare('SELECT id FROM applicant_codes WHERE case_id = ? AND code_hash = ? AND used_at IS NULL AND expires_at > ?')
        .get(row.id, sha256(normalized), at) : null;
    if (!credential) {
      withTransaction(db, () => {
        if (row && !locked) {
          const failures = (access?.failed_attempts ?? 0) + 1;
          const lockedUntil = failures >= APPLICANT_MAX_FAILURES ? new Date(clock().getTime() + APPLICANT_LOCK_MS).toISOString() : null;
          db.prepare(`INSERT INTO applicant_access (case_id, failed_attempts, locked_until) VALUES (?, ?, ?)
            ON CONFLICT(case_id) DO UPDATE SET failed_attempts = excluded.failed_attempts, locked_until = excluded.locked_until`)
            .run(row.id, lockedUntil ? 0 : failures, lockedUntil);
        }
        // No attempted number, code, or token is put in the audit log.
        appendAudit(db, { actor: 'anonymous', event: 'applicant.sign_in_failed', details: { locked }, at });
      });
      throw new AppError(401, 'applicant_sign_in_failed', FAILURE);
    }
    return withTransaction(db, () => {
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + APPLICANT_ABSOLUTE_TIMEOUT_MS).toISOString();
      const consumed = db.prepare('UPDATE applicant_codes SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?').run(at, credential.id, at);
      if (consumed.changes !== 1) throw new AppError(401, 'applicant_sign_in_failed', FAILURE);
      db.prepare('DELETE FROM applicant_access WHERE case_id = ?').run(row.id);
      db.prepare('INSERT INTO applicant_sessions (token_hash, case_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(sha256(token), row.id, at, at, expiresAt);
      appendAudit(db, { actor: 'applicant', event: 'applicant.signed_in', caseId: row.id, at });
      return { token, applicationNumber: row.application_number, expiresAt };
    });
  }

  function applicationForToken(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const hash = sha256(token);
    const session = db.prepare(`SELECT s.*, c.application_number FROM applicant_sessions s
      JOIN cases c ON c.id = s.case_id WHERE s.token_hash = ?`).get(hash);
    if (!session) return null;
    if (session.expires_at <= now() || new Date(session.last_seen_at).getTime() + APPLICANT_IDLE_TIMEOUT_MS <= clock().getTime()) {
      db.prepare('DELETE FROM applicant_sessions WHERE token_hash = ?').run(hash);
      return null;
    }
    db.prepare('UPDATE applicant_sessions SET last_seen_at = ? WHERE token_hash = ?').run(now(), hash);
    return { caseId: session.case_id, applicationNumber: session.application_number };
  }

  function signOut(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return;
    const hash = sha256(token);
    const session = db.prepare('SELECT case_id FROM applicant_sessions WHERE token_hash = ?').get(hash);
    db.prepare('DELETE FROM applicant_sessions WHERE token_hash = ?').run(hash);
    if (session) appendAudit(db, { actor: 'applicant', event: 'applicant.signed_out', caseId: session.case_id, at: now() });
  }

  return { issueCode, issueCodeWithinTransaction, revoke, signIn, applicationForToken, signOut };
}
