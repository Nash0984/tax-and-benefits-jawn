import { DatabaseSync } from 'node:sqlite';
import { chmodSync } from 'node:fs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { createAuthorityRegistry } from './authorityRegistry.js';
import { createRuleSourceRegistry } from './ruleSourceRegistry.js';
import { createContactCenterProviderSettings } from './contactCenterProviderSettings.js';
import { createAgencyRegistry } from './agencyRegistry.js';
import { ensureContactCenterProviderSchema } from './contactCenterProviderSchema.js';
import { createAdaptiveInterviewDraftService } from '../interviews/adaptiveInterviewDraftService.js';

export const MAX_PLATFORM_OWNERS = 3;
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const fail = (status, code, message) => { throw new AppError(status, code, message); };
const clerkIdValid = (id) => typeof id === 'string' && /^user_[A-Za-z0-9]{1,100}$/.test(id);
const ownerAccountIdValid = (id) => typeof id === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
function exact(input, keys) {
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).sort().join(',') !== [...keys].sort().join(',')) {
    fail(400, 'invalid_platform_input', 'Provide only the required platform-owner fields.');
  }
}

export function openPlatformDatabase(path) {
  const db = new DatabaseSync(path);
  try {
    if (path !== ':memory:') {
      chmodSync(path, 0o600);
      db.exec('PRAGMA busy_timeout = 5000');
    }
    db.exec(`PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS platform_owner_accounts (
        id TEXT PRIMARY KEY,
        clerk_id TEXT NOT NULL UNIQUE,
        owner_type TEXT NOT NULL CHECK(owner_type IN ('initial','additional')),
        created_at TEXT NOT NULL,
        created_by TEXT REFERENCES platform_owner_accounts(id),
        revoked_at TEXT
      );
      CREATE TABLE IF NOT EXISTS platform_setup (id INTEGER PRIMARY KEY CHECK(id=1), code_hash TEXT NOT NULL, expires_at TEXT NOT NULL);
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
    const ownerAccountColumns = db.prepare('PRAGMA table_info(platform_owner_accounts)').all().map(({ name }) => name);
    if (!ownerAccountColumns.includes('revoked_at')) {
      db.exec('ALTER TABLE platform_owner_accounts ADD COLUMN revoked_at TEXT');
    }
    const legacyOwnerTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='platform_owner'").get();
    if (legacyOwnerTable) {
      const legacyOwner = db.prepare('SELECT id, clerk_id, created_at FROM platform_owner WHERE singleton=1').get();
      if (legacyOwner) {
        const conflictingAccount = db.prepare(`SELECT id, clerk_id FROM platform_owner_accounts
          WHERE id=? OR clerk_id=?`).get(legacyOwner.id, legacyOwner.clerk_id);
        if (conflictingAccount && (conflictingAccount.id !== legacyOwner.id || conflictingAccount.clerk_id !== legacyOwner.clerk_id)) {
          throw new Error('The stored platform owner conflicts with the account roster; resolve the identity before removing the duplicate owner record.');
        }
        db.prepare(`INSERT OR IGNORE INTO platform_owner_accounts (id, clerk_id, owner_type, created_at, created_by, revoked_at)
          VALUES (?, ?, 'initial', ?, NULL, NULL)`).run(legacyOwner.id, legacyOwner.clerk_id, legacyOwner.created_at);
      }
      ensureContactCenterProviderSchema(db);
      db.exec('DROP TABLE platform_owner');
    } else {
      ensureContactCenterProviderSchema(db);
    }
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='platform_access'").get()) {
      db.exec('DROP TABLE platform_access');
    }
    if (path !== ':memory:') db.exec('PRAGMA journal_mode=WAL');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function createPlatformOwner({ db, clock = () => new Date() }) {
  const now = () => clock().toISOString();
  const hasOwner = () => Boolean(db.prepare("SELECT 1 FROM platform_owner_accounts WHERE owner_type='initial' AND revoked_at IS NULL").get());
  const ownerForClerk = (clerkId) => {
    if (!clerkIdValid(clerkId)) return null;
    const owner = db.prepare(`SELECT id, clerk_id AS clerkId, owner_type AS ownerType, created_at AS createdAt
      FROM platform_owner_accounts WHERE clerk_id = ? AND revoked_at IS NULL`).get(clerkId);
    return owner ? { ...owner, isInitialOwner: owner.ownerType === 'initial' } : null;
  };
  function requireOwner(clerkId) {
    if (!clerkIdValid(clerkId)) fail(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    const owner = ownerForClerk(clerkId);
    if (!owner) fail(403, 'platform_owner_required', 'Only the platform owner can do that.');
    return owner;
  }
  function requireInitialOwner(clerkId) {
    const owner = requireOwner(clerkId);
    if (!owner.isInitialOwner) fail(403, 'initial_platform_owner_required', 'Only the initial platform owner can manage owner accounts.');
    return owner;
  }
  const ruleSourceRegistry = createRuleSourceRegistry({ db, requireOwner, clock });
  const authorityRegistry = createAuthorityRegistry({ db, requireOwner, clock });
  const contactCenterProviderSettings = createContactCenterProviderSettings({ db, requireOwner, clock });
  const agencyRegistry = createAgencyRegistry({ db, requireOwner, clock });
  const interviewDrafts = createAdaptiveInterviewDraftService({ db, clock });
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
      db.prepare(`INSERT INTO platform_owner_accounts (id, clerk_id, owner_type, created_at, created_by)
        VALUES (?, ?, 'initial', ?, NULL)`).run(id, clerkId, now());
      db.prepare('DELETE FROM platform_setup').run();
      appendAudit(db, { actor: `platform-owner:${id}`, event: 'platform.owner_established', at: now() });
      return { claimed: true };
    });
  }
  function listOwners(clerkId) {
    requireInitialOwner(clerkId);
    const owners = db.prepare(`SELECT id, clerk_id AS clerkUserId, owner_type AS ownerType,
      created_at AS createdAt FROM platform_owner_accounts WHERE revoked_at IS NULL
      ORDER BY CASE owner_type WHEN 'initial' THEN 0 ELSE 1 END, created_at, id`).all();
    return { owners: owners.map((owner) => ({ ...owner, isInitialOwner: owner.ownerType === 'initial' })), maximumOwners: MAX_PLATFORM_OWNERS };
  }
  function addOwner(input, clerkId) {
    const initial = requireInitialOwner(clerkId);
    exact(input, ['clerkUserId']);
    if (!clerkIdValid(input.clerkUserId)) {
      fail(400, 'invalid_platform_identity', 'Choose an existing Clerk identity.');
    }
    if (ownerForClerk(input.clerkUserId)) fail(409, 'platform_owner_already_exists', 'That identity already has platform-owner access.');
    const revoked = db.prepare(`SELECT id FROM platform_owner_accounts
      WHERE clerk_id=? AND revoked_at IS NOT NULL AND owner_type='additional'`).get(input.clerkUserId);
    const count = Number(db.prepare('SELECT COUNT(*) AS count FROM platform_owner_accounts WHERE revoked_at IS NULL').get().count);
    if (count >= MAX_PLATFORM_OWNERS) fail(409, 'platform_owner_limit_reached', 'The platform-owner account limit has been reached.');
    const id = revoked?.id ?? randomUUID();
    if (revoked) {
      db.prepare(`UPDATE platform_owner_accounts SET created_at=?, created_by=?, revoked_at=NULL
        WHERE id=? AND owner_type='additional'`).run(now(), initial.id, id);
    } else {
      db.prepare(`INSERT INTO platform_owner_accounts (id, clerk_id, owner_type, created_at, created_by, revoked_at)
        VALUES (?, ?, 'additional', ?, ?, NULL)`).run(id, input.clerkUserId, now(), initial.id);
    }
    appendAudit(db, {
      actor: `platform-owner:${initial.id}`,
      event: 'platform.owner_account.added',
      details: { ownerId: id },
      at: now(),
    });
    return listOwners(clerkId);
  }
  function removeOwner(ownerId, clerkId) {
    const initial = requireInitialOwner(clerkId);
    if (typeof ownerId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(ownerId)) {
      fail(400, 'invalid_platform_owner', 'Choose a valid additional platform-owner account.');
    }
    const target = db.prepare("SELECT id FROM platform_owner_accounts WHERE id=? AND owner_type='additional' AND revoked_at IS NULL").get(ownerId);
    if (!target) fail(404, 'platform_owner_not_found', 'That additional platform-owner account was not found.');
    db.prepare('UPDATE platform_owner_accounts SET revoked_at=? WHERE id=?').run(now(), ownerId);
    appendAudit(db, {
      actor: `platform-owner:${initial.id}`,
      event: 'platform.owner_account.removed',
      details: { ownerId },
      at: now(),
    });
    return listOwners(clerkId);
  }
  function pairedAudit(tenantDb, ownerId, event, details) {
    if (!verifyAuditLog(db).ok || !verifyAuditLog(tenantDb).ok) {
      fail(503, 'platform_audit_unavailable', 'Owner casework is unavailable because an audit trail needs attention.');
    }
    const entry = { actor: `platform-owner:${ownerId}`, event, details, at: now() };
    appendAudit(db, entry);
    appendAudit(tenantDb, entry);
  }
  function selectAgency(agencyId, clerkId, agencies) {
    const owner = requireOwner(clerkId);
    const tenant = typeof agencyId === 'string' ? agencies.get(agencyId) : null;
    if (!tenant) fail(404, 'agency_not_available', 'Choose an agency that is available to this platform.');
    if (!verifyAuditLog(db).ok) {
      fail(503, 'platform_audit_unavailable', 'Agency selection is unavailable because the platform audit trail needs attention.');
    }
    appendAudit(db, {
      actor: `platform-owner:${owner.id}`,
      event: 'platform.agency_context.selected',
      details: { agencyId: tenant.agencyId },
      at: now(),
    });
    return { agencyId: tenant.agencyId, agencyName: tenant.agencyBranding.get().agencyDisplayName };
  }
  function recordCaseworkRequest(context, tenantDb, details) {
    if (!context || !ownerAccountIdValid(context.ownerId) || typeof context.agencyId !== 'string') {
      fail(403, 'platform_owner_required', 'A verified platform-owner agency context is required.');
    }
    return withTransaction(db, () => withTransaction(tenantDb, () => pairedAudit(
      tenantDb, context.ownerId, 'platform.agency_casework.request', {
        agencyId: context.agencyId, ...details,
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
  return {
    hasOwner, ownerForClerk, requireOwner, requireInitialOwner, issueSetup, claim, listOwners, addOwner, removeOwner,
    selectAgency, recordCaseworkRequest, history,
    listRuleSources: ruleSourceRegistry.list,
    updateRuleSource: ruleSourceRegistry.update,
    ruleSourceHistory: ruleSourceRegistry.history,
    ruleSourceRepositories: ruleSourceRegistry.repositories,
    listAuthorityRecords: authorityRegistry.list,
    authorityImport: authorityRegistry.imported,
    agencyRegistry,
    interviewDrafts,
    listAgencyRegistry: agencyRegistry.list,
    agencyRegistryServiceSummary: agencyRegistry.agencyServiceSummary,
    agencyRegistryOptions: agencyRegistry.options,
    createAgencyRegistryRecord: agencyRegistry.create,
    addAgencyProgramRelationship: agencyRegistry.addProgramRelationship,
    addAgencyJurisdictionAuthority: agencyRegistry.addJurisdictionAuthority,
    addAgencyRuleAttribution: agencyRegistry.addRuleAttribution,
    addAgencyUnresolvedScope: agencyRegistry.addUnresolvedScope,
    updateAgencyService: agencyRegistry.updateService,
    retireAgencyProgramRelationship: agencyRegistry.retireProgramRelationship,
    retireAgencyJurisdictionAuthority: agencyRegistry.retireJurisdictionAuthority,
    retireAgencyRuleAttribution: agencyRegistry.retireRuleAttribution,
    resolveAgencyUnresolvedScope: agencyRegistry.resolveUnresolvedScope,
    retireAgencyRegistryRecord: agencyRegistry.retire,
    listContactCenterProviders: contactCenterProviderSettings.list,
    updateContactCenterProvider: contactCenterProviderSettings.update,
  };
}
