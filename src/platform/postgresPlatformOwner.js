import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { appendPostgresAudit, verifyPostgresAuditLog } from '../audit/postgresAuditLog.js';
import { withPostgresTransaction } from '../database/postgresPool.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { MAX_PLATFORM_OWNERS } from './platformConstants.js';
import { createPostgresAuthorityRegistry } from './postgresAuthorityRegistry.js';
import { createPostgresRuleSourceRegistry } from './postgresRuleSourceRegistry.js';
import { createPostgresContactCenterProviderSettings } from './postgresContactCenterProviderSettings.js';
import { createPostgresAgencyRegistry } from './postgresAgencyRegistry.js';
import { createPostgresAdaptiveInterviewDraftService } from '../interviews/postgresAdaptiveInterviewDrafts.js';
import { installedSharedRules } from '../rules/shared/release.js';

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

export function createPostgresPlatformOwner({
  pool,
  clock = () => new Date(),
  sharedRuleRelease = installedSharedRules(),
}) {
  const now = () => clock().toISOString();

  async function hasOwner(client = pool) {
    const { rows } = await client.query(
      "SELECT 1 FROM platform_owner_accounts WHERE owner_type = 'initial' AND revoked_at IS NULL LIMIT 1",
    );
    return rows.length > 0;
  }

  async function ownerForClerk(clerkId, client = pool) {
    if (!clerkIdValid(clerkId)) return null;
    const { rows } = await client.query(
      `SELECT id, clerk_id AS "clerkId", owner_type AS "ownerType", created_at AS "createdAt"
       FROM platform_owner_accounts
       WHERE clerk_id = $1 AND revoked_at IS NULL`,
      [clerkId],
    );
    const owner = rows[0];
    return owner ? { ...owner, isInitialOwner: owner.ownerType === 'initial' } : null;
  }

  async function requireOwner(clerkId) {
    if (!clerkIdValid(clerkId)) fail(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    const owner = await ownerForClerk(clerkId);
    if (!owner) fail(403, 'platform_owner_required', 'Only the platform owner can do that.');
    return owner;
  }

  async function requireInitialOwner(clerkId) {
    const owner = await requireOwner(clerkId);
    if (!owner.isInitialOwner) fail(403, 'initial_platform_owner_required', 'Only the initial platform owner can manage owner accounts.');
    return owner;
  }

  const ruleSourceRegistry = createPostgresRuleSourceRegistry({ pool, requireOwner, clock });
  const authorityRegistry = createPostgresAuthorityRegistry({ pool, requireOwner });
  const contactCenterProviderSettings = createPostgresContactCenterProviderSettings({ pool, requireOwner, clock });
  const agencyRegistry = createPostgresAgencyRegistry({
    pool, requireOwner, clock, sharedRuleRelease,
  });
  const interviewDrafts = createPostgresAdaptiveInterviewDraftService({ pool, clock });

  async function issueSetup() {
    return withPostgresTransaction(pool, async (client) => {
      if (await hasOwner(client)) {
        fail(409, 'platform_owner_already_set', 'Platform ownership is already established. Use the existing Clerk identity.');
      }
      const code = randomBytes(32).toString('base64url');
      const expiresAt = new Date(clock().getTime() + 30 * 60000).toISOString();
      await client.query(
        `INSERT INTO platform_setup (id, code_hash, expires_at)
         VALUES (1, $1, $2)
         ON CONFLICT (id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at`,
        [sha256(code), expiresAt],
      );
      await appendPostgresAudit(client, { actor: 'private platform operator', event: 'platform.setup_issued', at: now() });
      return { code, expiresAt };
    });
  }

  async function claim(input, clerkId) {
    if (!clerkIdValid(clerkId)) fail(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    exact(input, ['code']);
    return withPostgresTransaction(pool, async (client) => {
      if (await hasOwner(client)) fail(409, 'platform_owner_already_set', 'Platform ownership is already established.');
      const { rows } = await client.query('SELECT code_hash, expires_at FROM platform_setup WHERE id = 1 FOR UPDATE');
      const setup = rows[0];
      if (typeof input.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.code)
        || !setup || setup.expires_at <= now() || setup.code_hash !== sha256(input.code)) {
        fail(401, 'invalid_platform_setup', 'The setup code is invalid or expired. Generate a new code in the private Shell.');
      }
      const id = randomUUID();
      await client.query(
        `INSERT INTO platform_owner_accounts (id, clerk_id, owner_type, created_at, created_by)
         VALUES ($1, $2, 'initial', $3, NULL)`,
        [id, clerkId, now()],
      );
      await client.query('DELETE FROM platform_setup');
      await appendPostgresAudit(client, { actor: `platform-owner:${id}`, event: 'platform.owner_established', at: now() });
      return { claimed: true };
    });
  }

  async function listOwners(clerkId) {
    await requireInitialOwner(clerkId);
    const { rows } = await pool.query(
      `SELECT id, clerk_id AS "clerkUserId", owner_type AS "ownerType", created_at AS "createdAt"
       FROM platform_owner_accounts
       WHERE revoked_at IS NULL
       ORDER BY CASE owner_type WHEN 'initial' THEN 0 ELSE 1 END, created_at, id`,
    );
    return {
      owners: rows.map((owner) => ({ ...owner, isInitialOwner: owner.ownerType === 'initial' })),
      maximumOwners: MAX_PLATFORM_OWNERS,
    };
  }

  async function addOwner(input, clerkId) {
    const initial = await requireInitialOwner(clerkId);
    exact(input, ['clerkUserId']);
    if (!clerkIdValid(input.clerkUserId)) {
      fail(400, 'invalid_platform_identity', 'Choose an existing Clerk identity.');
    }
    await withPostgresTransaction(pool, async (client) => {
      if (await ownerForClerk(input.clerkUserId, client)) {
        fail(409, 'platform_owner_already_exists', 'That identity already has platform-owner access.');
      }
      const { rows: revokedRows } = await client.query(
        `SELECT id FROM platform_owner_accounts
         WHERE clerk_id = $1 AND revoked_at IS NOT NULL AND owner_type = 'additional'`,
        [input.clerkUserId],
      );
      const { rows: countRows } = await client.query(
        'SELECT COUNT(*)::int AS count FROM platform_owner_accounts WHERE revoked_at IS NULL',
      );
      if (Number(countRows[0].count) >= MAX_PLATFORM_OWNERS) {
        fail(409, 'platform_owner_limit_reached', 'The platform-owner account limit has been reached.');
      }
      const id = revokedRows[0]?.id ?? randomUUID();
      if (revokedRows[0]) {
        await client.query(
          `UPDATE platform_owner_accounts SET created_at = $1, created_by = $2, revoked_at = NULL
           WHERE id = $3 AND owner_type = 'additional'`,
          [now(), initial.id, id],
        );
      } else {
        await client.query(
          `INSERT INTO platform_owner_accounts (id, clerk_id, owner_type, created_at, created_by, revoked_at)
           VALUES ($1, $2, 'additional', $3, $4, NULL)`,
          [id, input.clerkUserId, now(), initial.id],
        );
      }
      await appendPostgresAudit(client, {
        actor: `platform-owner:${initial.id}`,
        event: 'platform.owner_account.added',
        details: { ownerId: id },
        at: now(),
      });
    });
    return listOwners(clerkId);
  }

  async function removeOwner(ownerId, clerkId) {
    const initial = await requireInitialOwner(clerkId);
    if (typeof ownerId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(ownerId)) {
      fail(400, 'invalid_platform_owner', 'Choose a valid additional platform-owner account.');
    }
    await withPostgresTransaction(pool, async (client) => {
      const { rows } = await client.query(
        "SELECT id FROM platform_owner_accounts WHERE id = $1 AND owner_type = 'additional' AND revoked_at IS NULL",
        [ownerId],
      );
      if (rows.length === 0) fail(404, 'platform_owner_not_found', 'That additional platform-owner account was not found.');
      await client.query('UPDATE platform_owner_accounts SET revoked_at = $1 WHERE id = $2', [now(), ownerId]);
      await appendPostgresAudit(client, {
        actor: `platform-owner:${initial.id}`,
        event: 'platform.owner_account.removed',
        details: { ownerId },
        at: now(),
      });
    });
    return listOwners(clerkId);
  }

  async function selectAgency(agencyId, clerkId, agencies) {
    const owner = await requireOwner(clerkId);
    const tenant = typeof agencyId === 'string' ? agencies.get(agencyId) : null;
    if (!tenant) fail(404, 'agency_not_available', 'Choose an agency that is available to this platform.');
    if (!(await verifyPostgresAuditLog(pool)).ok) {
      fail(503, 'platform_audit_unavailable', 'Agency selection is unavailable because the platform audit trail needs attention.');
    }
    await appendPostgresAudit(pool, {
      actor: `platform-owner:${owner.id}`,
      event: 'platform.agency_context.selected',
      details: { agencyId: tenant.agencyId },
      at: now(),
    });
    return { agencyId: tenant.agencyId, agencyName: tenant.agencyBranding.get().agencyDisplayName };
  }

  async function recordCaseworkRequest(context, tenantDb, details) {
    if (!context || !ownerAccountIdValid(context.ownerId) || typeof context.agencyId !== 'string') {
      fail(403, 'platform_owner_required', 'A verified platform-owner agency context is required.');
    }
    if (!(await verifyPostgresAuditLog(pool)).ok || !verifyAuditLog(tenantDb).ok) {
      fail(503, 'platform_audit_unavailable', 'Owner casework is unavailable because an audit trail needs attention.');
    }
    const entry = {
      actor: `platform-owner:${context.ownerId}`,
      event: 'platform.agency_casework.request',
      details: { agencyId: context.agencyId, ...details },
      at: now(),
    };
    await appendPostgresAudit(pool, entry);
    withTransaction(tenantDb, () => appendAudit(tenantDb, entry));
  }

  async function history(clerkId) {
    await requireOwner(clerkId);
    const { rows } = await pool.query('SELECT seq, at, event, details_json FROM audit_log ORDER BY seq DESC LIMIT 50');
    return {
      events: rows.map((row) => {
        const details = JSON.parse(row.details_json);
        return {
          seq: Number(row.seq),
          at: row.at,
          event: row.event,
          agencyId: details.agencyId ?? null,
          reasonCode: details.reasonCode ?? null,
          method: details.method ?? null,
          route: details.route ?? null,
          status: details.status ?? null,
          caseId: Number.isSafeInteger(details.caseId) ? details.caseId : null,
          documentId: Number.isSafeInteger(details.documentId) ? details.documentId : null,
        };
      }),
    };
  }

  async function listRuleCurrentness(clerkId, filters) {
    await requireOwner(clerkId);
    return sharedRuleRelease.currentness(filters);
  }

  return Object.freeze({
    hasOwner,
    ownerForClerk,
    requireOwner,
    requireInitialOwner,
    issueSetup,
    claim,
    listOwners,
    addOwner,
    removeOwner,
    selectAgency,
    recordCaseworkRequest,
    history,
    listRuleSources: ruleSourceRegistry.list,
    listRuleCurrentness,
    updateRuleSource: ruleSourceRegistry.update,
    ruleSourceHistory: ruleSourceRegistry.history,
    ruleSourceRepositories: ruleSourceRegistry.repositories,
    listAuthorityRecords: authorityRegistry.list,
    authorityImport: authorityRegistry.imported,
    agencyRegistry,
    sharedRuleRelease,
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
  });
}
