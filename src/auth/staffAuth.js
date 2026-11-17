// Staff accounts and sign-in sessions. Passwords are stored as salted scrypt hashes. A session cookie holds a random
// token and the database holds only the token's SHA-256, so a copy of the database cannot be used to sign in.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { normalizeStaffInviteEmail } from '../messaging/resendStaffInvite.js';

export const ROLES = ['caseworker', 'admin'];
export const MINIMUM_PASSWORD_LENGTH = 12;
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000;
export const MAXIMUM_FAILED_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60 * 1000;

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const SCRYPT = { N: 16384, r: 8, p: 1, keyLength: 32 };
const GENERIC_FAILURE = 'Wrong username or password, or the account is locked. If you tried several times, wait 15 minutes.';
// Checked when the username is unknown, so a missing account takes as long to refuse as a wrong password.
const DUMMY_HASH = hashPassword('not-a-real-password');

const reject = (status, code, message) => new AppError(status, code, message);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
function protectPlatformAccount(row) {
  if (row?.platform_owner_id) throw reject(409, 'platform_owner_protected', 'Platform-owner access cannot be changed or linked through agency administration.');
}

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT.keyLength, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function checkPassword(password, stored) {
  const [scheme, cost, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(hash ?? '', 'base64');
  const actual = scryptSync(password, Buffer.from(salt ?? '', 'base64'), expected.length, { N: Number(cost), r: SCRYPT.r, p: SCRYPT.p });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// 16 characters from an alphabet with no look-alike letters. Shown once, then changed at first sign-in.
export function generatePassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(randomBytes(16), (byte) => alphabet.charAt(byte % alphabet.length)).join('');
}

function checkNewPassword(password, username) {
  if (typeof password !== 'string' || password.length < MINIMUM_PASSWORD_LENGTH) throw reject(400, 'weak_password', `The password must be at least ${MINIMUM_PASSWORD_LENGTH} characters.`);
  if (password.length > 200) throw reject(400, 'weak_password', 'The password is too long.');
  if (password.toLowerCase().includes(username.toLowerCase())) throw reject(400, 'weak_password', 'The password must not contain the username.');
}

const publicUser = (row) => ({ id: row.id, username: row.username, displayName: row.display_name, role: row.role, isOwner: row.is_owner === 1, mustChangePassword: row.must_change_password === 1 });

export function createStaffAuth({ db, clock = () => new Date() }) {
  const now = () => clock().toISOString();
  db.prepare('DELETE FROM staff_clerk_links WHERE expires_at <= ?').run(now());

  const countUsers = () => db.prepare('SELECT COUNT(*) AS n FROM staff_users WHERE platform_owner_id IS NULL').get().n;

  // Makes an account. Without a password it makes a temporary one, returns it once, and forces a change at first sign-in.
  function insertUser({ username, displayName, role, password }, actor, { requirePasswordChange = false } = {}) {
    const name = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!USERNAME_PATTERN.test(name)) throw reject(400, 'invalid_value', 'The username is 3 to 32 lowercase letters, digits, dots, dashes or underscores.');
    if (name.startsWith('platform.')) throw reject(400, 'invalid_value', 'That username prefix is reserved for audited platform access.');
    if (typeof displayName !== 'string' || displayName.trim() === '' || displayName.length > 100) throw reject(400, 'invalid_value', 'The display name is 1 to 100 characters.');
    if (!ROLES.includes(role)) throw reject(400, 'invalid_value', `The role must be one of: ${ROLES.join(', ')}.`);
    if (db.prepare('SELECT 1 FROM staff_users WHERE username = ?').get(name)) throw reject(409, 'user_exists', 'That username is taken.');
    const temporary = password === undefined;
    const chosen = temporary ? generatePassword() : password;
    const mustChangePassword = temporary || requirePasswordChange;
    if (!temporary) checkNewPassword(chosen, name);
    const at = now();
    const result = db
      .prepare('INSERT INTO staff_users (username, display_name, role, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, displayName.trim(), role, hashPassword(chosen), mustChangePassword ? 1 : 0, at);
    appendAudit(db, { actor, event: 'staff.created', details: { username: name, role }, at });
    return { user: publicUser(db.prepare('SELECT * FROM staff_users WHERE id = ?').get(Number(result.lastInsertRowid))), temporaryPassword: temporary ? chosen : undefined };
  }

  function createUser(input, actor, options) {
    return withTransaction(db, () => insertUser(input, actor, options));
  }

  const hasOwner = () => Boolean(db.prepare('SELECT 1 FROM staff_users WHERE is_owner = 1').get());
  function requireUnclaimedOwner() {
    if (hasOwner()) throw reject(409, 'owner_already_set', 'An owner is already set up for this agency. Sign in with that account.');
  }

  // Trusted Shell only: no HTTP route exposes setup-code issuance or ownership assignment.
  function issueOwnerSetup(actor) {
    return withTransaction(db, () => {
      requireUnclaimedOwner();
      const code = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + 30 * 60 * 1000).toISOString();
      db.prepare('INSERT OR REPLACE INTO staff_owner_setup (id, code_hash, expires_at) VALUES (1, ?, ?)').run(sha256(code), expiresAt);
      appendAudit(db, { actor, event: 'owner.setup_issued', at: now() });
      return { code, expiresAt };
    });
  }

  function recordOwner(userId, actor) {
    db.prepare('UPDATE staff_users SET is_owner = 1 WHERE id = ?').run(userId);
    db.prepare('DELETE FROM staff_owner_setup').run();
    appendAudit(db, { actor, event: 'owner.established', details: { userId }, at: now() });
    return { user: publicUser(db.prepare('SELECT * FROM staff_users WHERE id = ?').get(userId)) };
  }

  function assignOwner(username, actor) {
    return withTransaction(db, () => {
      requireUnclaimedOwner();
      const name = typeof username === 'string' ? username.trim().toLowerCase() : '';
      const row = db.prepare('SELECT * FROM staff_users WHERE username = ?').get(name);
      if (!row || row.role !== 'admin' || row.disabled_at !== null) throw reject(400, 'owner_needs_admin', 'Choose an existing, active administrator account.');
      protectPlatformAccount(row);
      return recordOwner(row.id, actor);
    });
  }

  function completeOwnerSetup(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).sort().join(',') !== 'code,displayName,password,username') {
      throw reject(400, 'invalid_value', 'Provide the setup code, username, display name, and password.');
    }
    return withTransaction(db, () => {
      requireUnclaimedOwner();
      const setup = db.prepare('SELECT * FROM staff_owner_setup WHERE id = 1').get();
      if (typeof input.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.code)
        || !setup || setup.expires_at <= now() || sha256(input.code) !== setup.code_hash) {
        throw reject(401, 'invalid_owner_setup', 'The setup code is invalid or expired. Generate a new code in the private Shell.');
      }
      if (typeof input.password !== 'string') throw reject(400, 'weak_password', 'Choose a password of at least 12 characters.');
      const result = insertUser({ username: input.username, displayName: input.displayName, password: input.password, role: 'admin' }, 'owner setup');
      return recordOwner(result.user.id, 'owner setup');
    });
  }

  function checkClerkId(id) {
    if (typeof id !== 'string' || !/^user_[A-Za-z0-9]{1,100}$/.test(id)) throw reject(401, 'sign_in_required', 'Sign in with Clerk to continue.');
  }

  function userForClerkId(id) {
    if (typeof id !== 'string' || !/^user_[A-Za-z0-9]{1,100}$/.test(id)) return null;
    const row = db.prepare('SELECT * FROM staff_users WHERE clerk_user_id = ? AND disabled_at IS NULL AND platform_owner_id IS NULL').get(id);
    return row ? { ...publicUser(row), mustChangePassword: false } : null;
  }

  function completeClerkOwnerSetup(input, clerkId) {
    checkClerkId(clerkId);
    if (!input || Object.keys(input).sort().join(',') !== 'code,displayName,username') {
      throw reject(400, 'invalid_value', 'Provide the setup code, username, and display name.');
    }
    return withTransaction(db, () => {
      requireUnclaimedOwner();
      if (db.prepare('SELECT 1 FROM staff_users WHERE clerk_user_id = ?').get(clerkId)) throw reject(409, 'staff_already_linked', 'This identity already has an agency account. Use the private Shell to designate an existing administrator as owner.');
      const setup = db.prepare('SELECT * FROM staff_owner_setup WHERE id = 1').get();
      if (typeof input.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.code)
        || !setup || setup.expires_at <= now() || sha256(input.code) !== setup.code_hash) {
        throw reject(401, 'invalid_owner_setup', 'The setup code is invalid or expired. Generate a new code in the private Shell.');
      }
      // Local passwords are not usable in Clerk mode and are never returned.
      const result = insertUser({ username: input.username, displayName: input.displayName, role: 'admin' }, 'Clerk owner setup');
      db.prepare('UPDATE staff_users SET clerk_user_id = ?, must_change_password = 0 WHERE id = ?').run(clerkId, result.user.id);
      return recordOwner(result.user.id, 'Clerk owner setup');
    });
  }

  function clerkLinkTarget(username) {
    const row = db.prepare('SELECT * FROM staff_users WHERE username = ? AND disabled_at IS NULL').get(String(username).trim().toLowerCase());
    if (!row) throw reject(404, 'user_not_found', 'Choose an active staff account.');
    protectPlatformAccount(row);
    if (row.clerk_user_id) throw reject(409, 'staff_already_linked', 'This staff account is already linked to Clerk.');
    return row;
  }

  function insertClerkLink(username, actor, invitedEmail) {
      const row = clerkLinkTarget(username);
      const code = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + 30 * 60 * 1000).toISOString();
      const emailHash = invitedEmail === undefined
        ? null
        : createHmac('sha256', code).update(normalizeStaffInviteEmail(invitedEmail)).digest('hex');
      db.prepare('INSERT OR REPLACE INTO staff_clerk_links(user_id, code_hash, expires_at, email_hash) VALUES (?, ?, ?, ?)').run(row.id, sha256(code), expiresAt, emailHash);
      appendAudit(db, { actor, event: 'staff.clerk_link_issued', details: { userId: row.id }, at: now() });
      return { code, expiresAt };
  }

  function issueClerkLink(username, actor, invitedEmail) {
    return withTransaction(db, () => insertClerkLink(username, actor, invitedEmail));
  }

  function assertClerkLinkTarget(username) {
    return { staffUserId: clerkLinkTarget(username).id };
  }

  function cancelClerkLink(username, code, actor) {
    const name = String(username ?? '').trim().toLowerCase();
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) return { cancelled: false };
    return withTransaction(db, () => {
      const row = db.prepare('SELECT id FROM staff_users WHERE username = ? AND clerk_user_id IS NULL AND disabled_at IS NULL').get(name);
      if (!row || db.prepare('DELETE FROM staff_clerk_links WHERE user_id = ? AND code_hash = ?').run(row.id, sha256(code)).changes === 0) {
        return { cancelled: false };
      }
      appendAudit(db, { actor, event: 'staff.clerk_link_cancelled', details: { userId: row.id }, at: now() });
      return { cancelled: true };
    });
  }

  // Grant creation and code issuance succeed together. No local password is exposed.
  function createClerkGrant(input, actor) {
    return withTransaction(db, () => {
      const { user } = insertUser({ username: input.username, displayName: input.displayName, role: input.role }, actor);
      return { user, link: insertClerkLink(user.username, actor, input.inviteEmail) };
    });
  }

  function linkClerkAccount(input, clerkId, verifiedEmail) {
    checkClerkId(clerkId);
    if (!input || Object.keys(input).join(',') !== 'code' || typeof input.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.code)) {
      throw reject(401, 'invalid_staff_link', 'The link code is invalid or expired.');
    }
    return withTransaction(db, () => {
      db.prepare('DELETE FROM staff_clerk_links WHERE expires_at <= ?').run(now());
      if (db.prepare('SELECT 1 FROM staff_users WHERE clerk_user_id = ?').get(clerkId)) throw reject(409, 'staff_already_linked', 'This identity is already linked to an agency staff account.');
      const row = db.prepare(`SELECT u.*, l.email_hash FROM staff_clerk_links l JOIN staff_users u ON u.id = l.user_id
        WHERE l.code_hash = ? AND l.expires_at > ? AND u.disabled_at IS NULL AND u.clerk_user_id IS NULL AND u.platform_owner_id IS NULL`).get(sha256(input.code), now());
      if (!row) throw reject(401, 'invalid_staff_link', 'The link code is invalid or expired.');
      if (verifiedEmail !== undefined && !row.email_hash) throw reject(401, 'invalid_staff_link', 'The link code is invalid or expired.');
      if (row.email_hash) {
        let emailHash;
        try {
          emailHash = createHmac('sha256', input.code).update(normalizeStaffInviteEmail(verifiedEmail)).digest('hex');
        } catch {
          throw reject(401, 'invalid_staff_link', 'The link code is invalid or expired.');
        }
        if (!/^[0-9a-f]{64}$/.test(row.email_hash)
          || emailHash.length !== row.email_hash.length
          || !timingSafeEqual(Buffer.from(emailHash, 'hex'), Buffer.from(row.email_hash, 'hex'))) {
          throw reject(401, 'invalid_staff_link', 'The link code is invalid or expired.');
        }
      }
      db.prepare('UPDATE staff_users SET clerk_user_id = ?, must_change_password = 0, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(clerkId, row.id);
      db.prepare('DELETE FROM staff_sessions WHERE user_id = ?').run(row.id);
      db.prepare('DELETE FROM staff_clerk_links WHERE user_id = ?').run(row.id);
      appendAudit(db, { actor: 'Clerk account linking', event: 'staff.clerk_linked', details: { userId: row.id }, at: now() });
      return { user: userForClerkId(clerkId) };
    });
  }

  function listUsers() {
    db.prepare('DELETE FROM staff_clerk_links WHERE expires_at <= ?').run(now());
    return db.prepare(`SELECT u.id, u.username, u.display_name, u.role, u.is_owner, u.must_change_password,
      u.disabled_at, u.locked_until, u.clerk_user_id IS NOT NULL AS linked, l.expires_at AS link_expires_at
      FROM staff_users u LEFT JOIN staff_clerk_links l ON l.user_id = u.id WHERE u.platform_owner_id IS NULL ORDER BY u.username`).all()
      .map((row) => ({
        ...publicUser(row), disabled: row.disabled_at !== null, lockedUntil: row.locked_until,
        linked: row.linked === 1,
        linkExpiresAt: row.disabled_at === null && !row.linked && row.link_expires_at > now() ? row.link_expires_at : null,
      }));
  }

  // Update the existing grant only: identity linkage, status, codes and case history stay intact.
  function updateUser(username, input, actor) {
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).sort().join(',') !== 'displayName,role'
      || typeof input.displayName !== 'string' || !input.displayName.trim() || input.displayName.length > 100
      || !ROLES.includes(input.role)) {
      throw reject(400, 'invalid_value', 'Provide a display name of 1 to 100 characters and a caseworker or admin role.');
    }
    return withTransaction(db, () => {
      const row = db.prepare('SELECT * FROM staff_users WHERE username = ?').get(String(username).toLowerCase());
      if (!row) throw reject(404, 'user_not_found', 'No such staff account.');
      protectPlatformAccount(row);
      if (row.is_owner === 1 && input.role !== 'admin') {
        throw reject(409, 'owner_protected', 'The owner must remain an administrator. Ownership cannot be changed here.');
      }
      if (row.role === 'admin' && input.role !== 'admin' && row.disabled_at === null
        && db.prepare("SELECT COUNT(*) AS n FROM staff_users WHERE role = 'admin' AND disabled_at IS NULL AND platform_owner_id IS NULL").get().n <= 1) {
        throw reject(409, 'last_admin', 'This is the only active admin. Make another active admin first.');
      }
      const displayName = input.displayName.trim();
      if (displayName !== row.display_name || input.role !== row.role) {
        db.prepare('UPDATE staff_users SET display_name = ?, role = ? WHERE id = ?').run(displayName, input.role, row.id);
        appendAudit(db, {
          actor, event: 'staff.updated',
          details: {
            userId: row.id, username: row.username,
            before: { displayName: row.display_name, role: row.role },
            after: { displayName, role: input.role },
          },
          at: now(),
        });
      }
      return { user: publicUser(db.prepare('SELECT * FROM staff_users WHERE id = ?').get(row.id)) };
    });
  }

  function setDisabled(username, disabled, actor) {
    const row = db.prepare('SELECT * FROM staff_users WHERE username = ?').get(String(username).toLowerCase());
    if (!row) throw reject(404, 'user_not_found', 'No such staff account.');
    protectPlatformAccount(row);
    if (disabled && row.is_owner === 1) throw reject(409, 'owner_protected', 'The owner account cannot be disabled.');
    if (disabled && row.role === 'admin' && db.prepare("SELECT COUNT(*) AS n FROM staff_users WHERE role = 'admin' AND disabled_at IS NULL AND platform_owner_id IS NULL").get().n <= 1) {
      throw reject(409, 'last_admin', 'This is the only active admin. Make another admin first.');
    }
    return withTransaction(db, () => {
      const at = now();
      db.prepare('UPDATE staff_users SET disabled_at = ? WHERE id = ?').run(disabled ? at : null, row.id);
      if (disabled) {
        db.prepare('DELETE FROM staff_sessions WHERE user_id = ?').run(row.id);
        db.prepare('DELETE FROM staff_clerk_links WHERE user_id = ?').run(row.id);
      }
      appendAudit(db, { actor, event: disabled ? 'staff.disabled' : 'staff.enabled', details: { username: row.username }, at });
      return { username: row.username, disabled };
    });
  }

  function resetPassword(username, actor, suppliedPassword) {
    const row = db.prepare('SELECT * FROM staff_users WHERE username = ?').get(String(username).toLowerCase());
    if (!row) throw reject(404, 'user_not_found', 'No such staff account.');
    protectPlatformAccount(row);
    const temporary = suppliedPassword === undefined ? generatePassword() : suppliedPassword;
    if (suppliedPassword !== undefined) checkNewPassword(temporary, row.username);
    return withTransaction(db, () => {
      const at = now();
      db.prepare('UPDATE staff_users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(hashPassword(temporary), row.id);
      db.prepare('DELETE FROM staff_sessions WHERE user_id = ?').run(row.id);
      appendAudit(db, { actor, event: 'staff.password_reset', details: { username: row.username }, at });
      return { username: row.username, temporaryPassword: suppliedPassword === undefined ? temporary : undefined };
    });
  }

  function signIn(username, password) {
    const name = typeof username === 'string' ? username.trim().toLowerCase().slice(0, 64) : '';
    const row = db.prepare('SELECT * FROM staff_users WHERE username = ?').get(name);
    const at = now();
    const locked = row?.locked_until && row.locked_until > at;
    const good = checkPassword(typeof password === 'string' ? password.slice(0, 200) : '', row?.password_hash ?? DUMMY_HASH);
    if (!row || row.platform_owner_id || locked || row.disabled_at !== null || !good) {
      // The failure is saved first and the error thrown after, because an error inside the transaction would undo the count and the log entry.
      withTransaction(db, () => {
        if (row && !locked && row.disabled_at === null) {
          const failures = row.failed_attempts + 1;
          const lockUntil = failures >= MAXIMUM_FAILED_ATTEMPTS ? new Date(clock().getTime() + LOCK_MS).toISOString() : null;
          db.prepare('UPDATE staff_users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(lockUntil ? 0 : failures, lockUntil, row.id);
        }
        appendAudit(db, { actor: 'anonymous', event: 'staff.sign_in_failed', details: { username: name, locked: Boolean(locked) }, at });
      });
      throw reject(401, 'sign_in_failed', GENERIC_FAILURE);
    }
    return withTransaction(db, () => {
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + ABSOLUTE_TIMEOUT_MS).toISOString();
      db.prepare('UPDATE staff_users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(row.id);
      db.prepare('INSERT INTO staff_sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(sha256(token), row.id, at, at, expiresAt);
      appendAudit(db, { actor: row.display_name, event: 'staff.signed_in', details: { username: row.username }, at });
      return { token, expiresAt, user: publicUser(row) };
    });
  }

  // Returns the signed-in user for a cookie token, or null. A session ends after 30 idle minutes or 8 hours in all.
  function userForToken(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const hash = sha256(token);
    const session = db.prepare('SELECT * FROM staff_sessions WHERE token_hash = ?').get(hash);
    if (!session) return null;
    const time = clock().getTime();
    const idleEnd = new Date(session.last_seen_at).getTime() + IDLE_TIMEOUT_MS;
    if (session.expires_at <= now() || idleEnd <= time) {
      db.prepare('DELETE FROM staff_sessions WHERE token_hash = ?').run(hash);
      return null;
    }
    const row = db.prepare('SELECT * FROM staff_users WHERE id = ?').get(session.user_id);
    if (!row || row.platform_owner_id || row.disabled_at !== null) return null;
    db.prepare('UPDATE staff_sessions SET last_seen_at = ? WHERE token_hash = ?').run(now(), hash);
    return publicUser(row);
  }

  function signOut(token, user) {
    if (typeof token !== 'string') return;
    db.prepare('DELETE FROM staff_sessions WHERE token_hash = ?').run(sha256(token));
    if (user) appendAudit(db, { actor: user.displayName, event: 'staff.signed_out', details: { username: user.username }, at: now() });
  }

  function changePassword(user, { currentPassword, newPassword }) {
    const row = db.prepare('SELECT * FROM staff_users WHERE id = ?').get(user.id);
    protectPlatformAccount(row);
    if (typeof currentPassword !== 'string' || !checkPassword(currentPassword.slice(0, 200), row.password_hash)) throw reject(403, 'wrong_password', 'The current password is wrong.');
    checkNewPassword(newPassword, row.username);
    if (newPassword === currentPassword) throw reject(400, 'weak_password', 'Choose a password you have not used just now.');
    return withTransaction(db, () => {
      const at = now();
      db.prepare('UPDATE staff_users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(hashPassword(newPassword), row.id);
      appendAudit(db, { actor: row.display_name, event: 'staff.password_changed', details: { username: row.username }, at });
      return { changed: true };
    });
  }

  return { countUsers, createUser, createClerkGrant, listUsers, updateUser, setDisabled, resetPassword, signIn, userForToken, signOut, changePassword, hasOwner, issueOwnerSetup, assignOwner, completeOwnerSetup, userForClerkId, completeClerkOwnerSetup, issueClerkLink, assertClerkLinkTarget, cancelClerkLink, linkClerkAccount };
}
