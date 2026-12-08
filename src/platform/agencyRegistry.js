import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { installedSharedRules } from '../rules/shared/release.js';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';

const fail = (status, code, message) => { throw new AppError(status, code, message); };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const nonempty = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const exact = (input, keys) => {
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).sort().join(',') !== [...keys].sort().join(',')) {
    fail(400, 'invalid_agency_registry_input', 'Provide only the agency registry fields shown on this form.');
  }
};
const validDate = (value) => typeof value === 'string' && DATE.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export const AGENCY_REGISTRY_SCHEMA = `
CREATE TABLE IF NOT EXISTS platform_agency_registry (
  agency_id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  identity_source_url TEXT NOT NULL,
  identity_citation TEXT NOT NULL,
  identity_quote TEXT NOT NULL,
  identity_quote_sha256 TEXT NOT NULL,
  identity_checked_on TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('recorded','retired')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  retired_by TEXT,
  retired_at TEXT
);
CREATE INDEX IF NOT EXISTS platform_agency_registry_name
  ON platform_agency_registry(status, legal_name, agency_id);

CREATE TABLE IF NOT EXISTS platform_agency_authority_relationships (
  relationship_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  authority_role TEXT NOT NULL CHECK(authority_role IN ('issuer','administrator')),
  program_code TEXT NOT NULL,
  jurisdiction_code TEXT NOT NULL,
  source_checked_on TEXT NOT NULL,
  effective_from TEXT,
  effective_to TEXT,
  source_url TEXT NOT NULL,
  citation TEXT NOT NULL,
  source_quote TEXT NOT NULL,
  source_quote_sha256 TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('recorded','retired')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  retired_by TEXT,
  retired_at TEXT
);
CREATE INDEX IF NOT EXISTS platform_agency_relationships_scope
  ON platform_agency_authority_relationships(status, program_code, jurisdiction_code);
CREATE INDEX IF NOT EXISTS platform_agency_relationships_agency
  ON platform_agency_authority_relationships(agency_id, status, created_at);
`;

function httpsUrl(value, fieldName) {
  if (!nonempty(value, 2048)) fail(400, 'invalid_agency_source', `${fieldName} must be an HTTPS source link.`);
  let url;
  try { url = new URL(value); } catch { fail(400, 'invalid_agency_source', `${fieldName} must be an HTTPS source link.`); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
    fail(400, 'invalid_agency_source', `${fieldName} must be an HTTPS source link without embedded credentials.`);
  }
  return url.toString();
}

function evidence(input, fields) {
  exact(input, fields);
  const { sourceUrl, citation, quote, sourceCheckedOn } = input;
  if (!nonempty(citation, 2000) || !nonempty(quote, 20000) || !validDate(sourceCheckedOn)) {
    fail(400, 'invalid_agency_source', 'Each authority record needs a citation, an exact source excerpt, and the date it was checked.');
  }
  return {
    sourceUrl: httpsUrl(sourceUrl, 'Source URL'),
    citation: citation.trim(),
    quote,
    quoteSha256: sha256(quote),
    sourceCheckedOn,
  };
}

let cachedSharedCatalog;

function sharedCatalog() {
  if (cachedSharedCatalog) return cachedSharedCatalog;
  const release = installedSharedRules();
  const listed = release.list({ limit: release.identity.recordCount });
  const programs = [...new Set(listed.records.map((record) => record.program))].sort();
  const jurisdictions = [...new Set(listed.records.map((record) => record.jurisdiction))].sort();
  cachedSharedCatalog = {
    release: {
      repository: release.identity.repository,
      revision: release.identity.revision,
    },
    programs,
    jurisdictions,
  };
  return cachedSharedCatalog;
}

function canonicalCode(value, options, label) {
  if (typeof value !== 'string' || !value.trim()) fail(400, 'invalid_agency_scope', `Choose a program and jurisdiction from the installed source catalog.`);
  const match = options.find((option) => option.toLocaleLowerCase('en-US') === value.trim().toLocaleLowerCase('en-US'));
  if (!match) fail(400, 'invalid_agency_scope', `${label} is not present in the installed source catalog.`);
  return match;
}

function validateRelationship(input, catalog) {
  const fields = ['authorityRole', 'programCode', 'jurisdictionCode', 'sourceUrl', 'citation', 'quote', 'sourceCheckedOn'];
  const allowed = [...fields, 'effectiveFrom', 'effectiveTo'];
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).some((key) => !allowed.includes(key))
    || fields.some((key) => !Object.hasOwn(input, key))) {
    fail(400, 'invalid_agency_registry_input', 'Each relationship needs program, jurisdiction, dated source evidence, and optional effective dates.');
  }
  if (typeof input.authorityRole !== 'string'
    || !['issuer', 'administrator'].includes(input.authorityRole.trim().toLocaleLowerCase('en-US'))) {
    fail(400, 'invalid_agency_authority_role', 'Choose whether this agency issues the authority or administers the program.');
  }
  const source = evidence({
    sourceUrl: input.sourceUrl,
    citation: input.citation,
    quote: input.quote,
    sourceCheckedOn: input.sourceCheckedOn,
  }, ['sourceUrl', 'citation', 'quote', 'sourceCheckedOn']);
  const effectiveFrom = input.effectiveFrom ?? null;
  const effectiveTo = input.effectiveTo ?? null;
  if (effectiveFrom !== null && !validDate(effectiveFrom)
    || effectiveTo !== null && !validDate(effectiveTo)
    || effectiveTo && (!effectiveFrom || effectiveTo < effectiveFrom)
    || effectiveFrom && source.sourceCheckedOn < effectiveFrom
    || effectiveTo && source.sourceCheckedOn > effectiveTo) {
    fail(400, 'invalid_agency_effective_dates', 'Effective dates must be valid, and an end date requires a start date no earlier than it.');
  }
  return {
    relationshipId: randomUUID(),
    authorityRole: input.authorityRole.trim().toLocaleLowerCase('en-US'),
    programCode: canonicalCode(input.programCode, catalog.programs, 'Program'),
    jurisdictionCode: canonicalCode(input.jurisdictionCode, catalog.jurisdictions, 'Jurisdiction'),
    sourceCheckedOn: source.sourceCheckedOn,
    effectiveFrom,
    effectiveTo,
    sourceUrl: source.sourceUrl,
    citation: source.citation,
    sourceQuote: source.quote,
    sourceQuoteSha256: source.quoteSha256,
  };
}

function rowToAgency(row, relationships) {
  return {
    agencyId: row.agency_id,
    legalName: row.legal_name,
    displayName: row.display_name,
    identityEvidence: {
      sourceUrl: row.identity_source_url,
      citation: row.identity_citation,
      quote: row.identity_quote,
      quoteSha256: row.identity_quote_sha256,
      checkedOn: row.identity_checked_on,
    },
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    relationships: relationships.map((entry) => ({
      relationshipId: entry.relationship_id,
      authorityRole: entry.authority_role,
      programCode: entry.program_code,
      jurisdictionCode: entry.jurisdiction_code,
      sourceCheckedOn: entry.source_checked_on,
      effectiveFrom: entry.effective_from,
      effectiveTo: entry.effective_to,
      sourceUrl: entry.source_url,
      citation: entry.citation,
      sourceQuote: entry.source_quote,
      sourceQuoteSha256: entry.source_quote_sha256,
      status: entry.status,
    })),
  };
}

export function createAgencyRegistry({ db, requireOwner, clock = () => new Date() }) {
  db.exec(AGENCY_REGISTRY_SCHEMA);
  const now = () => clock().toISOString();

  function requireHealthyAudit() {
    if (!verifyAuditLog(db).ok) {
      fail(503, 'platform_audit_unavailable', 'Agency registry changes are unavailable because the platform audit trail needs attention.');
    }
  }

  function getRecord(agencyId) {
    const row = db.prepare('SELECT * FROM platform_agency_registry WHERE agency_id=?').get(agencyId);
    if (!row) return null;
    const relationships = db.prepare(`SELECT * FROM platform_agency_authority_relationships
      WHERE agency_id=? ORDER BY created_at,relationship_id`).all(agencyId);
    return rowToAgency(row, relationships);
  }

  function options(clerkId) {
    requireOwner(clerkId);
    return sharedCatalog();
  }

  function list(clerkId, { search = '', status = 'recorded', offset = 0, limit = 50 } = {}) {
    requireOwner(clerkId);
    if (typeof search !== 'string' || search.length > 200 || /[\u0000-\u001f]/.test(search)
      || !['recorded', 'retired', 'all'].includes(status)
      || !Number.isSafeInteger(offset) || offset < 0
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      fail(400, 'invalid_agency_registry_query', 'Use a search under 200 characters and valid result pagination.');
    }
    const statusClause = status === 'all' ? '' : 'status=? AND ';
    const searchClause = search.trim() ? `(legal_name LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\')` : '';
    const where = `WHERE ${statusClause}${searchClause || '1=1'}`;
    const escaped = search.trim().replace(/[\\%_]/g, '\\$&');
    const pattern = `%${escaped}%`;
    const parameters = [
      ...(status === 'all' ? [] : [status]),
      ...(search.trim() ? [pattern, pattern] : []),
    ];
    const total = Number(db.prepare(`SELECT COUNT(*) AS total FROM platform_agency_registry ${where}`).get(...parameters).total);
    const rows = db.prepare(`SELECT * FROM platform_agency_registry ${where}
      ORDER BY legal_name COLLATE NOCASE, agency_id LIMIT ? OFFSET ?`).all(...parameters, limit, offset);
    return {
      records: rows.map((row) => getRecord(row.agency_id)),
      total,
      offset,
      limit,
      sourceRelease: sharedCatalog().release,
    };
  }

  function workspaceSummary(clerkId, runtimes) {
    requireOwner(clerkId);
    if (!(runtimes instanceof Map)) fail(500, 'agency_registry_runtime_unavailable', 'The configured agency workspaces could not be checked.');
    const rows = db.prepare(`SELECT agency_id AS agencyId, legal_name AS legalName,
      display_name AS displayName, status FROM platform_agency_registry
      ORDER BY legal_name COLLATE NOCASE, agency_id`).all();
    const recorded = rows.filter((row) => row.status === 'recorded');
    const recordedIds = new Set(recorded.map((row) => row.agencyId));
    const configured = [...runtimes.values()].filter((runtime) => recordedIds.has(runtime.agencyId));
    const unregisteredWorkspaces = [...runtimes.values()].filter((runtime) => !recordedIds.has(runtime.agencyId));
    const configuredWithoutOwner = configured.filter((runtime) => !runtime.staffAuth.hasOwner())
      .map((runtime) => ({ agencyId: runtime.agencyId, displayName: runtime.agencyBranding.get().agencyDisplayName }));
    return {
      registeredCount: recorded.length,
      retiredCount: rows.length - recorded.length,
      configuredWorkspaceCount: configured.length,
      unconfiguredRecordCount: recorded.length - configured.length,
      unregisteredWorkspaceCount: unregisteredWorkspaces.length,
      configuredWithoutOwner,
    };
  }

  function create(input, clerkId) {
    const owner = requireOwner(clerkId);
    exact(input, ['legalName', 'displayName', 'identitySourceUrl', 'identityCitation',
      'identityQuote', 'identityCheckedOn', 'relationships']);
    if (!nonempty(input.legalName, 200) || !nonempty(input.displayName, 120)
      || !Array.isArray(input.relationships) || input.relationships.length < 1 || input.relationships.length > 64) {
      fail(400, 'invalid_agency_registry_input', 'Provide the agency’s legal name, display name, identity evidence, and at least one authority relationship.');
    }
    const identity = evidence({
      sourceUrl: input.identitySourceUrl,
      citation: input.identityCitation,
      quote: input.identityQuote,
      sourceCheckedOn: input.identityCheckedOn,
    }, ['sourceUrl', 'citation', 'quote', 'sourceCheckedOn']);
    const catalog = sharedCatalog();
    const relationships = input.relationships.map((item) => validateRelationship(item, catalog));
    const uniqueScopes = new Set();
    for (const relationship of relationships) {
      const scope = `${relationship.authorityRole}\u0000${relationship.programCode.toLocaleLowerCase('en-US')}\u0000${relationship.jurisdictionCode.toLocaleLowerCase('en-US')}`;
      if (uniqueScopes.has(scope)) fail(400, 'duplicate_agency_scope', 'Enter each program and jurisdiction relationship once.');
      uniqueScopes.add(scope);
    }
    const agencyId = randomUUID();
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const existing = db.prepare(`SELECT agency.agency_id, agency.identity_source_url,
        relationship.program_code, relationship.jurisdiction_code
        FROM platform_agency_registry AS agency
        LEFT JOIN platform_agency_authority_relationships AS relationship
          ON relationship.agency_id=agency.agency_id AND relationship.status='recorded'
        WHERE agency.status='recorded' AND agency.legal_name=? COLLATE NOCASE`).all(input.legalName.trim());
      const requestedScopes = new Set(relationships.map((relationship) =>
        `${relationship.programCode.toLocaleLowerCase('en-US')}\u0000${relationship.jurisdictionCode.toLocaleLowerCase('en-US')}`));
      const duplicate = existing.find((row) => row.identity_source_url === identity.sourceUrl
        || row.program_code && requestedScopes.has(
          `${row.program_code.toLocaleLowerCase('en-US')}\u0000${row.jurisdiction_code.toLocaleLowerCase('en-US')}`));
      if (duplicate) fail(409, 'agency_registry_record_exists', 'That agency identity or scope is already recorded. Open the existing agency and add the relationship there.');
      db.prepare(`INSERT INTO platform_agency_registry
        (agency_id,legal_name,display_name,identity_source_url,identity_citation,identity_quote,
         identity_quote_sha256,identity_checked_on,status,created_by,created_at,updated_by,updated_at)
        VALUES (?,?,?,?,?,?,?,?,'recorded',?,?,?,?)`)
        .run(agencyId, input.legalName.trim(), input.displayName.trim(), identity.sourceUrl,
          identity.citation, identity.quote, identity.quoteSha256, identity.sourceCheckedOn,
          owner.id, at, owner.id, at);
      const insertRelationship = db.prepare(`INSERT INTO platform_agency_authority_relationships
        (relationship_id,agency_id,authority_role,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
         source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'recorded',?,?)`);
      for (const relationship of relationships) {
        insertRelationship.run(relationship.relationshipId, agencyId, relationship.authorityRole, relationship.programCode,
          relationship.jurisdictionCode, relationship.sourceCheckedOn, relationship.effectiveFrom,
          relationship.effectiveTo, relationship.sourceUrl, relationship.citation,
          relationship.sourceQuote, relationship.sourceQuoteSha256, owner.id, at);
      }
      appendAudit(db, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.recorded',
        details: { agencyId, relationshipCount: relationships.length },
        at,
      });
      return getRecord(agencyId);
    });
  }

  function addRelationship(agencyId, input, clerkId) {
    const owner = requireOwner(clerkId);
    if (typeof agencyId !== 'string' || !UUID.test(agencyId)) {
      fail(400, 'invalid_agency_id', 'Choose a valid agency registry record.');
    }
    const relationship = validateRelationship(input, sharedCatalog());
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const agency = db.prepare('SELECT status FROM platform_agency_registry WHERE agency_id=?').get(agencyId);
      if (!agency || agency.status !== 'recorded') fail(404, 'agency_registry_record_not_found', 'That active agency registry record was not found.');
      const duplicate = db.prepare(`SELECT 1 FROM platform_agency_authority_relationships
        WHERE agency_id=? AND authority_role=? AND program_code=? COLLATE NOCASE AND jurisdiction_code=? COLLATE NOCASE
          AND status='recorded'`).get(agencyId, relationship.authorityRole,
        relationship.programCode, relationship.jurisdictionCode);
      if (duplicate) fail(409, 'agency_relationship_exists', 'That program and jurisdiction is already recorded. Retire it before adding a replacement.');
      db.prepare(`INSERT INTO platform_agency_authority_relationships
        (relationship_id,agency_id,authority_role,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
         source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'recorded',?,?)`)
        .run(relationship.relationshipId, agencyId, relationship.authorityRole, relationship.programCode,
          relationship.jurisdictionCode, relationship.sourceCheckedOn, relationship.effectiveFrom,
          relationship.effectiveTo, relationship.sourceUrl, relationship.citation,
          relationship.sourceQuote, relationship.sourceQuoteSha256, owner.id, at);
      db.prepare('UPDATE platform_agency_registry SET updated_by=?,updated_at=? WHERE agency_id=?')
        .run(owner.id, at, agencyId);
      appendAudit(db, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.relationship_recorded',
        details: { agencyId, relationshipId: relationship.relationshipId,
          authorityRole: relationship.authorityRole,
          programCode: relationship.programCode, jurisdictionCode: relationship.jurisdictionCode },
        at,
      });
      return getRecord(agencyId);
    });
  }

  function retire(agencyId, clerkId) {
    const owner = requireOwner(clerkId);
    if (typeof agencyId !== 'string' || !UUID.test(agencyId)) {
      fail(400, 'invalid_agency_id', 'Choose a valid agency registry record.');
    }
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const record = db.prepare('SELECT status FROM platform_agency_registry WHERE agency_id=?').get(agencyId);
      if (!record) fail(404, 'agency_registry_record_not_found', 'That agency registry record was not found.');
      if (record.status === 'retired') fail(409, 'agency_registry_record_retired', 'That agency registry record is already retired.');
      db.prepare(`UPDATE platform_agency_registry SET status='retired',retired_by=?,retired_at=?,updated_by=?,updated_at=?
        WHERE agency_id=?`).run(owner.id, at, owner.id, at, agencyId);
      db.prepare(`UPDATE platform_agency_authority_relationships SET status='retired',retired_by=?,retired_at=?
        WHERE agency_id=? AND status='recorded'`).run(owner.id, at, agencyId);
      appendAudit(db, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.retired',
        details: { agencyId },
        at,
      });
      return getRecord(agencyId);
    });
  }

  return { options, list, workspaceSummary, create, addRelationship, retire };
}
