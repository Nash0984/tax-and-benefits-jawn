import { DatabaseSync } from 'node:sqlite';
import { chmodSync } from 'node:fs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { createAuthorityRegistry } from './authorityRegistry.js';
import { createRuleSourceRegistry } from './ruleSourceRegistry.js';
import { createContactCenterProviderSettings } from './contactCenterProviderSettings.js';

export const PLATFORM_ACCESS_MS = 15 * 60 * 1000;
export const PLATFORM_REASONS = Object.freeze([
  { value: 'configuration', label: 'Agency configuration' },
  { value: 'staff_support', label: 'Staff access support' },
  { value: 'case_review', label: 'Case review' },
  { value: 'audit_review', label: 'Audit review' },
  { value: 'incident_response', label: 'Incident response' },
]);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const fail = (status, code, message) => { throw new AppError(status, code, message); };
const clerkIdValid = (id) => typeof id === 'string' && /^user_[A-Za-z0-9]{1,100}$/.test(id);
function exact(input, keys) {
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).sort().join(',') !== [...keys].sort().join(',')) {
    fail(400, 'invalid_platform_input', 'Provide only the required platform-owner fields.');
  }
}

export function openPlatformDatabase(path) {
  const db = new DatabaseSync(path);
  if (path !== ':memory:') chmodSync(path, 0o600);
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS platform_owner (id TEXT PRIMARY KEY, singleton INTEGER NOT NULL UNIQUE CHECK(singleton=1), clerk_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS platform_setup (id INTEGER PRIMARY KEY CHECK(id=1), code_hash TEXT NOT NULL, expires_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS platform_access (
      token_hash TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL REFERENCES platform_owner(id),
      agency_id TEXT NOT NULL, hostname TEXT NOT NULL, reason_code TEXT NOT NULL, expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, event TEXT NOT NULL,
      case_id INTEGER, details_json TEXT NOT NULL, previous_hash TEXT NOT NULL, hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS platform_rule_source (
      id TEXT PRIMARY KEY,
      catalog_key TEXT NOT NULL,
      repository TEXT NOT NULL,
      branch TEXT NOT NULL,
      commit_sha TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      programs_json TEXT NOT NULL,
      jurisdiction_scope TEXT NOT NULL,
      paths_json TEXT NOT NULL,
      notes TEXT NOT NULL,
      source_review_status TEXT NOT NULL CHECK(source_review_status IN ('unreviewed','primary_source_checked','candidate_only','do_not_use')),
      transfer_status TEXT NOT NULL CHECK(transfer_status IN ('not_started','selected','ported','deferred')),
      primary_source_url TEXT NOT NULL DEFAULT '',
      citation TEXT NOT NULL DEFAULT '',
      review_note TEXT NOT NULL DEFAULT '',
      transfer_reference TEXT NOT NULL DEFAULT '',
      source_reviewed_by TEXT,
      source_reviewed_at TEXT,
      updated_at TEXT NOT NULL,
      is_current INTEGER NOT NULL DEFAULT 1 CHECK(is_current IN (0,1))
    );
    CREATE INDEX IF NOT EXISTS platform_rule_source_current
      ON platform_rule_source(is_current, repository, title);
    CREATE INDEX IF NOT EXISTS platform_rule_source_catalog_key
      ON platform_rule_source(catalog_key, commit_sha);`);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode=WAL');
  return db;
}

export function createPlatformOwner({ db, clock = () => new Date() }) {
  const now = () => clock().toISOString();
  const hasOwner = () => Boolean(db.prepare('SELECT 1 FROM platform_owner').get());
  const ownerForClerk = (clerkId) => clerkIdValid(clerkId)
    ? db.prepare('SELECT id FROM platform_owner WHERE clerk_id = ?').get(clerkId) ?? null : null;
  function requireOwner(clerkId) {
    if (!clerkIdValid(clerkId)) fail(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    const owner = ownerForClerk(clerkId);
    if (!owner) fail(403, 'platform_owner_required', 'Only the platform owner can do that.');
    return owner;
  }
  const ruleSourceRegistry = createRuleSourceRegistry({ db, requireOwner, clock });
  const authorityRegistry = createAuthorityRegistry({ db, requireOwner, clock });
  const contactCenterProviderSettings = createContactCenterProviderSettings({ db, requireOwner, clock });
  function issueSetup() {
    return withTransaction(db, () => {
      if (hasOwner()) fail(409, 'platform_owner_already_set', 'Platform ownership is already established. Use the existing Clerk identity.');
      const code = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + 30 * 60000).toISOString();
      db.prepare('INSERT OR REPLACE INTO platform_setup VALUES (1, ?, ?)').run(sha256(code), expiresAt);
      appendAudit(db, { actor: 'private platform operator', event: 'platform.setup_issued', at: now() });
      return { code, expiresAt };
    });
  }
  function claim(input, clerkId) {
    if (!clerkIdValid(clerkId)) fail(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    exact(input, ['code']);
    return withTransaction(db, () => {
      if (hasOwner()) fail(409, 'platform_owner_already_set', 'Platform ownership is already established.');
      const setup = db.prepare('SELECT code_hash, expires_at FROM platform_setup WHERE id=1').get();
      if (typeof input.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.code)
        || !setup || setup.expires_at <= now() || setup.code_hash !== sha256(input.code)) {
        fail(401, 'invalid_platform_setup', 'The setup code is invalid or expired. Generate a new code in the private Shell.');
      }
      const id = randomUUID();
      db.prepare('INSERT INTO platform_owner VALUES (?, 1, ?, ?)').run(id, clerkId, now());
      db.prepare('DELETE FROM platform_setup').run();
      appendAudit(db, { actor: `platform-owner:${id}`, event: 'platform.owner_established', at: now() });
      return { claimed: true };
    });
  }
  function accessFor(clerkId, token, hostname) {
    const owner = ownerForClerk(clerkId);
    if (!owner || typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const access = db.prepare(`SELECT id, agency_id AS agencyId, reason_code AS reasonCode, expires_at AS expiresAt
      FROM platform_access WHERE token_hash=? AND owner_id=? AND hostname=? AND expires_at>?`)
      .get(sha256(token), owner.id, hostname, now());
    return access ? { ...access, ownerId: owner.id } : null;
  }
  function pairedAudit(tenantDb, ownerId, event, details) {
    if (!verifyAuditLog(db).ok || !verifyAuditLog(tenantDb).ok) {
      fail(503, 'platform_audit_unavailable', 'Audited access is unavailable because an audit trail needs attention.');
    }
    const entry = { actor: `platform-owner:${ownerId}`, event, details, at: now() };
    appendAudit(db, entry);
    appendAudit(tenantDb, entry);
  }
  function member(tenantDb, ownerId) {
    let row = tenantDb.prepare('SELECT id, username FROM staff_users WHERE platform_owner_id=?').get(ownerId);
    if (!row) {
      const username = `platform.${ownerId.replaceAll('-', '').slice(0, 22)}`;
      const result = tenantDb.prepare(`INSERT INTO staff_users
        (username, display_name, role, password_hash, must_change_password, created_at, platform_owner_id)
        VALUES (?, 'Platform owner (audited access)', 'admin', 'platform-only', 0, ?, ?)`).run(username, now(), ownerId);
      row = { id: Number(result.lastInsertRowid), username };
    }
    return { ...row, displayName: 'Platform owner (audited access)', role: 'admin', isOwner: false, isPlatformOwner: true, mustChangePassword: false };
  }
  function begin(input, clerkId, hostname, agencies) {
    const owner = requireOwner(clerkId);
    exact(input, ['agencyId', 'reasonCode']);
    const tenant = typeof input.agencyId === 'string' ? agencies.get(input.agencyId) : null;
    if (!tenant || !PLATFORM_REASONS.some((reason) => reason.value === input.reasonCode)) {
      fail(400, 'invalid_platform_access', 'Choose a configured agency and a listed access reason.');
    }
    return withTransaction(db, () => withTransaction(tenant.db, () => {
      const id = randomUUID();
      const expiresAt = new Date(clock().getTime() + PLATFORM_ACCESS_MS).toISOString();
      pairedAudit(tenant.db, owner.id, 'platform.agency_access.started', {
        accessId: id, agencyId: tenant.agencyId, reasonCode: input.reasonCode, expiresAt,
      });
      member(tenant.db, owner.id);
      const token = randomBytes(32).toString('base64url');
      // Replace access on this host; previous tokens cannot be replayed after switching.
      db.prepare('DELETE FROM platform_access WHERE owner_id=? AND hostname=?').run(owner.id, hostname);
      db.prepare('DELETE FROM platform_access WHERE expires_at<=?').run(now());
      db.prepare('INSERT INTO platform_access VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(sha256(token), id, owner.id, tenant.agencyId, hostname, input.reasonCode, expiresAt);
      return { token, access: { agencyId: tenant.agencyId, reasonCode: input.reasonCode, expiresAt } };
    }));
  }
  function end(clerkId, token, hostname, agencies) {
    const owner = requireOwner(clerkId);
    const access = accessFor(clerkId, token, hostname);
    return withTransaction(db, () => {
      if (access) {
        const tenant = agencies.get(access.agencyId);
        if (tenant) withTransaction(tenant.db, () => pairedAudit(tenant.db, owner.id, 'platform.agency_access.ended', {
          accessId: access.id, agencyId: access.agencyId, reasonCode: access.reasonCode,
        }));
      }
      if (typeof token === 'string') db.prepare('DELETE FROM platform_access WHERE token_hash=? AND owner_id=?').run(sha256(token), owner.id);
      return { ended: true };
    });
  }
  function recordRequest(access, tenantDb, details) {
    return withTransaction(db, () => withTransaction(tenantDb, () => pairedAudit(
      tenantDb, access.ownerId, 'platform.agency_access.request', {
        accessId: access.id, agencyId: access.agencyId, reasonCode: access.reasonCode, ...details,
      },
    )));
  }
  function history(clerkId) {
    requireOwner(clerkId);
    return { events: db.prepare('SELECT seq, at, event, details_json FROM audit_log ORDER BY seq DESC LIMIT 50').all().map((row) => {
      const details = JSON.parse(row.details_json);
      return { seq: row.seq, at: row.at, event: row.event, agencyId: details.agencyId ?? null,
        reasonCode: details.reasonCode ?? null, method: details.method ?? null, route: details.route ?? null, status: details.status ?? null,
        caseId: Number.isSafeInteger(details.caseId) ? details.caseId : null,
        documentId: Number.isSafeInteger(details.documentId) ? details.documentId : null };
    }) };
  }
  function recordDevelopmentSignIn(clerkId, tenantDb, details) {
    const owner = requireOwner(clerkId);
    return withTransaction(db, () => withTransaction(tenantDb, () => {
      pairedAudit(tenantDb, owner.id, `development.account_sign_in.${details.state}`, details);
    }));
  }
  return {
    hasOwner, ownerForClerk, requireOwner, issueSetup, claim, accessFor, begin, end, member, recordRequest, history,
    recordDevelopmentSignIn,
    listRuleSources: ruleSourceRegistry.list,
    updateRuleSource: ruleSourceRegistry.update,
    ruleSourceHistory: ruleSourceRegistry.history,
    ruleSourceRepositories: ruleSourceRegistry.repositories,
    listAuthorityRecords: authorityRegistry.list,
    authorityImport: authorityRegistry.imported,
    listContactCenterProviders: contactCenterProviderSettings.list,
    updateContactCenterProvider: contactCenterProviderSettings.update,
  };
}
