import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { installedSharedRules } from '../rules/shared/release.js';
import { hasAgencyPack } from '../interviews/agencyPackLoader.js';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { applyPlatformMigrations } from './platformMigrations.js';

const fail = (status, code, message) => { throw new AppError(status, code, message); };
const ID = /^(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;
const CODE = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const SERVICE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const PROGRAM_ROLES = new Set([
  'program_administrator',
  'state_agency',
  'oversight_authority',
  'funding_authority',
  'application_processor',
  'program_coordinator',
]);
const RULE_ROLES = new Set(['rule_issuer', 'state_agency', 'program_administrator']);
const AUTHORITY_SCOPES = new Set(['statewide', 'regional', 'local']);
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const nonempty = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

function exact(input, fields, code = 'invalid_agency_registry_input') {
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).sort().join(',') !== [...fields].sort().join(',')) {
    fail(400, code, 'Provide only the fields shown for this agency record.');
  }
}

function httpsUrl(value, label) {
  if (!nonempty(value, 2048)) fail(400, 'invalid_agency_source', `${label} must be an HTTPS source link.`);
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(400, 'invalid_agency_source', `${label} must be an HTTPS source link.`);
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
    fail(400, 'invalid_agency_source', `${label} must be an HTTPS link without embedded credentials.`);
  }
  return url.toString();
}

function evidence(input) {
  const fields = ['sourceUrl', 'citation', 'quote', 'sourceCheckedOn'];
  exact(input, fields);
  if (!nonempty(input.citation, 2000) || !nonempty(input.quote, 20000) || !validDate(input.sourceCheckedOn)) {
    fail(400, 'invalid_agency_source', 'Each relationship needs a citation, exact source excerpt, and date checked.');
  }
  return {
    sourceUrl: httpsUrl(input.sourceUrl, 'Source URL'),
    citation: input.citation.trim(),
    quote: input.quote,
    quoteSha256: sha256(input.quote),
    sourceCheckedOn: input.sourceCheckedOn,
  };
}

function effectiveDates(input) {
  const effectiveFrom = input.effectiveFrom ?? null;
  const effectiveTo = input.effectiveTo ?? null;
  if (effectiveFrom !== null && !validDate(effectiveFrom)
    || effectiveTo !== null && !validDate(effectiveTo)
    || effectiveTo && (!effectiveFrom || effectiveTo < effectiveFrom)) {
    fail(400, 'invalid_agency_effective_dates', 'Effective dates must be valid; an end date needs a start date.');
  }
  return { effectiveFrom, effectiveTo };
}

function code(value, label) {
  if (typeof value !== 'string' || !CODE.test(value.trim())) {
    fail(400, 'invalid_agency_scope', `${label} must be a short code using letters, numbers, dots, underscores, or hyphens.`);
  }
  return value.trim().toLowerCase();
}

function validateProgramRelationship(input) {
  const fields = ['agencyRole', 'programCode', 'jurisdictionCode', 'sourceUrl', 'citation', 'quote', 'sourceCheckedOn'];
  const allowed = [...fields, 'effectiveFrom', 'effectiveTo'];
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).some((key) => !allowed.includes(key))
    || fields.some((key) => !Object.hasOwn(input, key))) {
    fail(400, 'invalid_agency_registry_input', 'A program relationship needs a role, program, jurisdiction, and source evidence.');
  }
  if (!PROGRAM_ROLES.has(input.agencyRole)) {
    fail(400, 'invalid_agency_role', 'Choose the agency role supported by the cited source.');
  }
  const source = evidence({
    sourceUrl: input.sourceUrl,
    citation: input.citation,
    quote: input.quote,
    sourceCheckedOn: input.sourceCheckedOn,
  });
  return {
    relationshipId: randomUUID(),
    agencyRole: input.agencyRole,
    programCode: code(input.programCode, 'Program'),
    jurisdictionCode: code(input.jurisdictionCode, 'Jurisdiction'),
    ...effectiveDates(input),
    ...source,
  };
}

function validateJurisdictionAuthority(input) {
  const fields = ['jurisdictionCode', 'scope', 'sourceUrl', 'citation', 'quote', 'sourceCheckedOn'];
  const allowed = [...fields, 'programCode', 'effectiveFrom', 'effectiveTo'];
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).some((key) => !allowed.includes(key))
    || fields.some((key) => !Object.hasOwn(input, key))) {
    fail(400, 'invalid_agency_registry_input', 'A jurisdiction relationship needs scope and source evidence.');
  }
  if (!AUTHORITY_SCOPES.has(input.scope)) fail(400, 'invalid_agency_authority_scope', 'Choose a supported jurisdiction scope.');
  return {
    authorityId: randomUUID(),
    programCode: input.programCode == null ? null : code(input.programCode, 'Program'),
    jurisdictionCode: code(input.jurisdictionCode, 'Jurisdiction'),
    scope: input.scope,
    ...effectiveDates(input),
    ...evidence({
      sourceUrl: input.sourceUrl,
      citation: input.citation,
      quote: input.quote,
      sourceCheckedOn: input.sourceCheckedOn,
    }),
  };
}

function validateRuleAttribution(input) {
  const fields = ['ruleId', 'programCode', 'jurisdictionCode', 'agencyRole', 'sourceUrl', 'citation', 'quote', 'sourceCheckedOn'];
  const allowed = [...fields, 'effectiveFrom', 'effectiveTo'];
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).some((key) => !allowed.includes(key))
    || fields.some((key) => !Object.hasOwn(input, key))) {
    fail(400, 'invalid_agency_registry_input', 'A rule attribution needs a rule, role, scope, and source evidence.');
  }
  if (!nonempty(input.ruleId, 200) || !RULE_ROLES.has(input.agencyRole)) {
    fail(400, 'invalid_agency_rule_attribution', 'Choose a rule identifier and a role supported by the source.');
  }
  const release = installedSharedRules();
  const matches = release.list({ limit: release.identity.recordCount }).records
    .filter((record) => record.id.toLocaleLowerCase('en-US') === input.ruleId.trim().toLocaleLowerCase('en-US'));
  if (matches.length !== 1) fail(400, 'unknown_agency_rule', 'The rule identifier is not present in the installed rule release.');
  const rule = matches[0];
  const programCode = code(input.programCode, 'Program');
  const jurisdictionCode = code(input.jurisdictionCode, 'Jurisdiction');
  if (rule.program.toLocaleLowerCase('en-US') !== programCode
    || rule.jurisdiction.toLocaleLowerCase('en-US') !== jurisdictionCode) {
    fail(400, 'agency_rule_scope_mismatch', 'The rule identifier, program, and jurisdiction must match the installed rule record.');
  }
  return {
    attributionId: randomUUID(),
    ruleId: rule.id,
    programCode,
    jurisdictionCode,
    agencyRole: input.agencyRole,
    ...effectiveDates(input),
    ...evidence({
      sourceUrl: input.sourceUrl,
      citation: input.citation,
      quote: input.quote,
      sourceCheckedOn: input.sourceCheckedOn,
    }),
  };
}

function validateUnresolvedScope(input) {
  const fields = ['programCode', 'jurisdictionCode', 'sourceUrl', 'citation', 'quote', 'sourceCheckedOn', 'reason'];
  const allowed = [...fields, 'effectiveFrom', 'effectiveTo'];
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).some((key) => !allowed.includes(key))
    || fields.some((key) => !Object.hasOwn(input, key))) {
    fail(400, 'invalid_agency_registry_input', 'An unresolved scope needs its program, jurisdiction, source, and reason.');
  }
  if (!nonempty(input.reason, 2000)) fail(400, 'invalid_agency_scope_reason', 'Explain what the source does not establish.');
  return {
    reviewId: randomUUID(),
    programCode: code(input.programCode, 'Program'),
    jurisdictionCode: code(input.jurisdictionCode, 'Jurisdiction'),
    ...effectiveDates(input),
    ...evidence({
      sourceUrl: input.sourceUrl,
      citation: input.citation,
      quote: input.quote,
      sourceCheckedOn: input.sourceCheckedOn,
    }),
    reason: input.reason.trim(),
  };
}

function rowToAgency(row, related) {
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
    programRelationships: related.programRelationships.map((entry) => ({
      relationshipId: entry.relationship_id,
      agencyRole: entry.agency_role,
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
    jurisdictionAuthorities: related.jurisdictionAuthorities.map((entry) => ({
      authorityId: entry.authority_id,
      programCode: entry.program_code,
      jurisdictionCode: entry.jurisdiction_code,
      scope: entry.scope,
      sourceCheckedOn: entry.source_checked_on,
      effectiveFrom: entry.effective_from,
      effectiveTo: entry.effective_to,
      sourceUrl: entry.source_url,
      citation: entry.citation,
      sourceQuote: entry.source_quote,
      sourceQuoteSha256: entry.source_quote_sha256,
      status: entry.status,
    })),
    ruleAttributions: related.ruleAttributions.map((entry) => ({
      attributionId: entry.attribution_id,
      ruleId: entry.rule_id,
      programCode: entry.program_code,
      jurisdictionCode: entry.jurisdiction_code,
      agencyRole: entry.agency_role,
      sourceCheckedOn: entry.source_checked_on,
      effectiveFrom: entry.effective_from,
      effectiveTo: entry.effective_to,
      sourceUrl: entry.source_url,
      citation: entry.citation,
      sourceQuote: entry.source_quote,
      sourceQuoteSha256: entry.source_quote_sha256,
      status: entry.status,
    })),
    unresolvedScopes: related.unresolvedScopes.map((entry) => ({
      reviewId: entry.review_id,
      programCode: entry.program_code,
      jurisdictionCode: entry.jurisdiction_code,
      sourceCheckedOn: entry.source_checked_on,
      effectiveFrom: entry.effective_from,
      effectiveTo: entry.effective_to,
      sourceUrl: entry.source_url,
      citation: entry.citation,
      sourceQuote: entry.source_quote,
      reason: entry.reason,
      status: entry.status,
    })),
    localService: related.service ? {
      serviceId: related.service.service_id,
      agencyId: related.service.agency_id,
      serviceKey: related.service.service_key,
      serviceName: related.service.service_name,
      serviceKind: related.service.service_kind,
      status: related.service.status,
      route: null,
      updatedAt: related.service.updated_at,
    } : null,
  };
}

export function createAgencyRegistry({ db, requireOwner, clock = () => new Date() }) {
  applyPlatformMigrations(db, clock);
  const now = () => clock().toISOString();
  const today = () => now().slice(0, 10);

  function requireHealthyAudit() {
    if (!verifyAuditLog(db).ok) {
      fail(503, 'platform_audit_unavailable', 'Agency registry changes are unavailable because the audit trail needs attention.');
    }
  }

  function getRecord(agencyId) {
    const row = db.prepare('SELECT * FROM platform_agency_registry WHERE agency_id=?').get(agencyId);
    if (!row) return null;
    const related = {
      programRelationships: db.prepare(`SELECT * FROM platform_agency_program_relationships
        WHERE agency_id=? ORDER BY created_at,relationship_id`).all(agencyId),
      jurisdictionAuthorities: db.prepare(`SELECT * FROM platform_agency_jurisdiction_authorities
        WHERE agency_id=? ORDER BY created_at,authority_id`).all(agencyId),
      ruleAttributions: db.prepare(`SELECT * FROM platform_agency_rule_attributions
        WHERE agency_id=? ORDER BY created_at,attribution_id`).all(agencyId),
      unresolvedScopes: db.prepare(`SELECT * FROM platform_agency_scope_reviews
        WHERE agency_id=? ORDER BY created_at,review_id`).all(agencyId),
      service: db.prepare('SELECT * FROM platform_agency_services WHERE agency_id=?').get(agencyId) ?? null,
    };
    const agency = rowToAgency(row, related);
    if (agency.localService?.status === 'configured' && publicService(agency.localService.serviceKey)) {
      agency.localService.route = `/agency-services/${agency.localService.serviceKey}`;
    }
    return agency;
  }

  function options(clerkId) {
    requireOwner(clerkId);
    const release = installedSharedRules();
    const catalog = release.list({ limit: release.identity.recordCount });
    const storedPrograms = db.prepare(`SELECT DISTINCT program_code FROM platform_agency_program_relationships
      UNION SELECT DISTINCT program_code FROM platform_agency_scope_reviews`).all().map((row) => row.program_code);
    const storedJurisdictions = db.prepare(`SELECT DISTINCT jurisdiction_code FROM platform_agency_program_relationships
      UNION SELECT DISTINCT jurisdiction_code FROM platform_agency_jurisdiction_authorities
      UNION SELECT DISTINCT jurisdiction_code FROM platform_agency_scope_reviews`).all().map((row) => row.jurisdiction_code);
    return {
      release: { repository: release.identity.repository, revision: release.identity.revision },
      programs: [...new Set([...catalog.records.map((record) => record.program), ...storedPrograms])]
        .sort((a, b) => a.localeCompare(b)),
      jurisdictions: [...new Set([...catalog.records.map((record) => record.jurisdiction), ...storedJurisdictions])]
        .sort((a, b) => a.localeCompare(b)),
      roles: [...PROGRAM_ROLES].sort(),
      ruleRoles: [...RULE_ROLES].sort(),
      authorityScopes: [...AUTHORITY_SCOPES].sort(),
    };
  }

  function list(clerkId, { search = '', status = 'recorded', offset = 0, limit = 50 } = {}) {
    requireOwner(clerkId);
    if (typeof search !== 'string' || search.length > 200 || /[\u0000-\u001f]/.test(search)
      || !['recorded', 'retired', 'all'].includes(status)
      || !Number.isSafeInteger(offset) || offset < 0
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      fail(400, 'invalid_agency_registry_query', 'Use a bounded search and valid result pagination.');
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
      sourceRelease: options(clerkId).release,
    };
  }

  function agencyServiceSummary(clerkId, runtimes = new Map()) {
    requireOwner(clerkId);
    if (!(runtimes instanceof Map)) fail(500, 'agency_registry_runtime_unavailable', 'Agency service status could not be checked.');
    const counts = db.prepare(`SELECT
      SUM(CASE WHEN a.status='recorded' THEN 1 ELSE 0 END) AS registered,
      SUM(CASE WHEN a.status='retired' THEN 1 ELSE 0 END) AS retired,
      SUM(CASE WHEN a.status='recorded' AND s.status='configured' THEN 1 ELSE 0 END) AS configured
      FROM platform_agency_registry a
      LEFT JOIN platform_agency_services s ON s.agency_id=a.agency_id`).get();
    return {
      registeredCount: Number(counts.registered ?? 0),
      retiredCount: Number(counts.retired ?? 0),
      configuredAgencyServiceCount: Number(counts.configured ?? 0),
      agencyRecordsWithoutService: Number(counts.registered ?? 0) - Number(counts.configured ?? 0),
      servicesWithoutAgencyRecord: 0,
      configuredAgencyIds: db.prepare(`SELECT a.agency_id AS agencyId FROM platform_agency_registry a
        JOIN platform_agency_services s ON s.agency_id=a.agency_id
        WHERE a.status='recorded' AND s.status='configured' ORDER BY a.legal_name COLLATE NOCASE`).all()
        .map((row) => row.agencyId),
      configuredWithoutManager: [],
    };
  }

  function create(input, clerkId) {
    const owner = requireOwner(clerkId);
    exact(input, ['legalName', 'displayName', 'identitySourceUrl', 'identityCitation', 'identityQuote', 'identityCheckedOn']);
    if (!nonempty(input.legalName, 200) || !nonempty(input.displayName, 120)) {
      fail(400, 'invalid_agency_registry_input', 'Provide the agency name and display name.');
    }
    const identity = evidence({
      sourceUrl: input.identitySourceUrl,
      citation: input.identityCitation,
      quote: input.identityQuote,
      sourceCheckedOn: input.identityCheckedOn,
    });
    const agencyId = randomUUID();
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const existing = db.prepare(`SELECT agency_id FROM platform_agency_registry
        WHERE status='recorded' AND legal_name=? COLLATE NOCASE`).get(input.legalName.trim());
      if (existing) fail(409, 'agency_registry_record_exists', 'That agency identity is already recorded. Add scope to its existing record.');
      db.prepare(`INSERT INTO platform_agency_registry
        (agency_id,legal_name,display_name,identity_source_url,identity_citation,identity_quote,
         identity_quote_sha256,identity_checked_on,status,created_by,created_at,updated_by,updated_at)
        VALUES (?,?,?,?,?,?,?,?,'recorded',?,?,?,?)`)
        .run(agencyId, input.legalName.trim(), input.displayName.trim(), identity.sourceUrl,
          identity.citation, identity.quote, identity.quoteSha256, identity.sourceCheckedOn,
          owner.id, at, owner.id, at);
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event: 'platform.agency_registry.recorded',
        details: { agencyId }, at });
      return getRecord(agencyId);
    });
  }

  function addProgramRelationship(agencyId, input, clerkId) {
    const owner = requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const relationship = validateProgramRelationship(input);
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const agency = db.prepare(`SELECT status FROM platform_agency_registry WHERE agency_id=?`).get(agencyId);
      if (!agency || agency.status !== 'recorded') fail(404, 'agency_registry_record_not_found', 'That active agency record was not found.');
      const duplicate = db.prepare(`SELECT 1 FROM platform_agency_program_relationships
        WHERE agency_id=? AND agency_role=? AND program_code=? COLLATE NOCASE
          AND jurisdiction_code=? COLLATE NOCASE AND status='recorded'`).get(
        agencyId, relationship.agencyRole, relationship.programCode, relationship.jurisdictionCode);
      if (duplicate) fail(409, 'agency_program_relationship_exists', 'That source-backed relationship is already recorded.');
      db.prepare(`INSERT INTO platform_agency_program_relationships
        (relationship_id,agency_id,agency_role,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
         source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'recorded',?,?)`)
        .run(relationship.relationshipId, agencyId, relationship.agencyRole, relationship.programCode,
          relationship.jurisdictionCode, relationship.sourceCheckedOn, relationship.effectiveFrom, relationship.effectiveTo,
          relationship.sourceUrl, relationship.citation, relationship.quote, relationship.quoteSha256, owner.id, at);
      db.prepare('UPDATE platform_agency_registry SET updated_by=?,updated_at=? WHERE agency_id=?').run(owner.id, at, agencyId);
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event: 'platform.agency_registry.relationship_recorded',
        details: { agencyId, relationshipId: relationship.relationshipId, programCode: relationship.programCode,
          jurisdictionCode: relationship.jurisdictionCode, agencyRole: relationship.agencyRole }, at });
      return getRecord(agencyId);
    });
  }

  function addJurisdictionAuthority(agencyId, input, clerkId) {
    const owner = requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const authority = validateJurisdictionAuthority(input);
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const agency = db.prepare(`SELECT status FROM platform_agency_registry WHERE agency_id=?`).get(agencyId);
      if (!agency || agency.status !== 'recorded') fail(404, 'agency_registry_record_not_found', 'That active agency record was not found.');
      const duplicate = db.prepare(`SELECT 1 FROM platform_agency_jurisdiction_authorities
        WHERE agency_id=? AND jurisdiction_code=? COLLATE NOCASE
          AND COALESCE(program_code,'')=COALESCE(?,'') COLLATE NOCASE
          AND scope=? AND status='recorded'`)
        .get(agencyId, authority.jurisdictionCode, authority.programCode, authority.scope);
      if (duplicate) fail(409, 'agency_jurisdiction_authority_exists', 'That jurisdiction scope is already recorded.');
      db.prepare(`INSERT INTO platform_agency_jurisdiction_authorities
        (authority_id,agency_id,program_code,jurisdiction_code,scope,source_checked_on,effective_from,effective_to,
         source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'recorded',?,?)`)
        .run(authority.authorityId, agencyId, authority.programCode, authority.jurisdictionCode, authority.scope,
          authority.sourceCheckedOn, authority.effectiveFrom, authority.effectiveTo, authority.sourceUrl,
          authority.citation, authority.quote, authority.quoteSha256, owner.id, at);
      db.prepare('UPDATE platform_agency_registry SET updated_by=?,updated_at=? WHERE agency_id=?').run(owner.id, at, agencyId);
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event: 'platform.agency_registry.jurisdiction_recorded',
        details: { agencyId, authorityId: authority.authorityId, jurisdictionCode: authority.jurisdictionCode,
          scope: authority.scope }, at });
      return getRecord(agencyId);
    });
  }

  function addRuleAttribution(agencyId, input, clerkId) {
    const owner = requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const attribution = validateRuleAttribution(input);
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const agency = db.prepare(`SELECT status FROM platform_agency_registry WHERE agency_id=?`).get(agencyId);
      if (!agency || agency.status !== 'recorded') fail(404, 'agency_registry_record_not_found', 'That active agency record was not found.');
      const duplicate = db.prepare(`SELECT 1 FROM platform_agency_rule_attributions
        WHERE agency_id=? AND rule_id=? COLLATE NOCASE AND program_code=? COLLATE NOCASE
          AND jurisdiction_code=? COLLATE NOCASE AND agency_role=? AND status='recorded'`)
        .get(agencyId, attribution.ruleId, attribution.programCode, attribution.jurisdictionCode, attribution.agencyRole);
      if (duplicate) fail(409, 'agency_rule_attribution_exists', 'That source-backed rule attribution is already recorded.');
      db.prepare(`INSERT INTO platform_agency_rule_attributions
        (attribution_id,agency_id,rule_id,program_code,jurisdiction_code,agency_role,source_checked_on,effective_from,effective_to,
         source_url,citation,source_quote,source_quote_sha256,status,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'recorded',?,?)`)
        .run(attribution.attributionId, agencyId, attribution.ruleId, attribution.programCode,
          attribution.jurisdictionCode, attribution.agencyRole, attribution.sourceCheckedOn,
          attribution.effectiveFrom, attribution.effectiveTo, attribution.sourceUrl, attribution.citation,
          attribution.quote, attribution.quoteSha256, owner.id, at);
      db.prepare('UPDATE platform_agency_registry SET updated_by=?,updated_at=? WHERE agency_id=?').run(owner.id, at, agencyId);
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event: 'platform.agency_registry.rule_attribution_recorded',
        details: { agencyId, attributionId: attribution.attributionId, ruleId: attribution.ruleId,
          programCode: attribution.programCode, jurisdictionCode: attribution.jurisdictionCode }, at });
      return getRecord(agencyId);
    });
  }

  function addUnresolvedScope(agencyId, input, clerkId) {
    const owner = requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const scope = validateUnresolvedScope(input);
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const agency = db.prepare(`SELECT status FROM platform_agency_registry WHERE agency_id=?`).get(agencyId);
      if (!agency || agency.status !== 'recorded') fail(404, 'agency_registry_record_not_found', 'That active agency record was not found.');
      db.prepare(`INSERT INTO platform_agency_scope_reviews
        (review_id,agency_id,program_code,jurisdiction_code,source_checked_on,effective_from,effective_to,
         source_url,citation,source_quote,reason,status,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,'unresolved',?,?)`)
        .run(scope.reviewId, agencyId, scope.programCode, scope.jurisdictionCode, scope.sourceCheckedOn,
          scope.effectiveFrom, scope.effectiveTo, scope.sourceUrl, scope.citation, scope.quote, scope.reason, owner.id, at);
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event: 'platform.agency_registry.scope_unresolved',
        details: { agencyId, reviewId: scope.reviewId, programCode: scope.programCode,
          jurisdictionCode: scope.jurisdictionCode }, at });
      return getRecord(agencyId);
    });
  }

  function updateService(agencyId, input, clerkId) {
    const owner = requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    exact(input, ['serviceKey', 'serviceName', 'status']);
    if (typeof input.serviceKey !== 'string' || !SERVICE_KEY.test(input.serviceKey)
      || !nonempty(input.serviceName, 160) || !['configured', 'unavailable'].includes(input.status)) {
      fail(400, 'invalid_agency_service', 'Provide a service key, name, and configured or unavailable status.');
    }
    const serviceKey = input.serviceKey.trim().toLowerCase();
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const agency = db.prepare(`SELECT status FROM platform_agency_registry WHERE agency_id=?`).get(agencyId);
      if (!agency || agency.status !== 'recorded') fail(404, 'agency_registry_record_not_found', 'That active agency record was not found.');
      const current = db.prepare('SELECT * FROM platform_agency_services WHERE agency_id=?').get(agencyId);
      const conflicting = db.prepare('SELECT agency_id FROM platform_agency_services WHERE service_key=? COLLATE NOCASE AND agency_id<>?')
        .get(serviceKey, agencyId);
      if (conflicting) fail(409, 'agency_service_key_exists', 'That service path is already assigned to another agency.');
      if (current) {
        if (current.service_key !== serviceKey || current.service_name !== input.serviceName.trim()
          || current.status !== input.status) {
          db.prepare(`INSERT INTO platform_agency_service_history
            (history_id,service_id,service_key,service_name,status,replaced_by,replaced_at)
            VALUES (?,?,?,?,?,?,?)`)
            .run(randomUUID(), current.service_id, current.service_key, current.service_name,
              current.status, owner.id, at);
        }
        db.prepare(`UPDATE platform_agency_services SET service_key=?,service_name=?,status=?,updated_by=?,updated_at=?
          WHERE agency_id=?`).run(serviceKey, input.serviceName.trim(), input.status, owner.id, at, agencyId);
      } else {
        db.prepare(`INSERT INTO platform_agency_services
          (service_id,agency_id,service_key,service_name,service_kind,status,created_by,created_at,updated_by,updated_at)
          VALUES (?,?,?,?,'local_registry_service',?,?,?, ?,?)`)
          .run(randomUUID(), agencyId, serviceKey, input.serviceName.trim(), input.status, owner.id, at, owner.id, at);
      }
      db.prepare('UPDATE platform_agency_registry SET updated_by=?,updated_at=? WHERE agency_id=?').run(owner.id, at, agencyId);
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event: 'platform.agency_registry.service_updated',
        details: { agencyId, serviceKey, status: input.status }, at });
      return getRecord(agencyId);
    });
  }

  function changeRelatedStatus(agencyId, recordId, kind, clerkId) {
    const owner = requireOwner(clerkId);
    if (!ID.test(agencyId) || !ID.test(recordId)) fail(400, 'invalid_agency_id', 'Choose valid agency and relationship records.');
    const definitions = {
      program: ['platform_agency_program_relationships', 'relationship_id', 'platform.agency_registry.relationship_retired'],
      jurisdiction: ['platform_agency_jurisdiction_authorities', 'authority_id', 'platform.agency_registry.jurisdiction_retired'],
      rule: ['platform_agency_rule_attributions', 'attribution_id', 'platform.agency_registry.rule_attribution_retired'],
    };
    const definition = definitions[kind];
    if (!definition) fail(400, 'invalid_agency_relationship', 'Choose a supported relationship type.');
    const [table, idColumn, event] = definition;
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const result = db.prepare(`UPDATE ${table} SET status='retired',retired_by=?,retired_at=?
        WHERE ${idColumn}=? AND agency_id=? AND status='recorded'`).run(owner.id, at, recordId, agencyId);
      if (!result.changes) fail(404, 'agency_relationship_not_found', 'That active relationship was not found.');
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event, details: { agencyId, recordId }, at });
      return getRecord(agencyId);
    });
  }

  function resolveUnresolvedScope(agencyId, reviewId, clerkId) {
    const owner = requireOwner(clerkId);
    if (!ID.test(agencyId) || !ID.test(reviewId)) fail(400, 'invalid_agency_id', 'Choose valid agency and unresolved-scope records.');
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const scope = db.prepare(`SELECT program_code,jurisdiction_code FROM platform_agency_scope_reviews
        WHERE review_id=? AND agency_id=? AND status='unresolved'`).get(reviewId, agencyId);
      if (!scope) fail(404, 'agency_unresolved_scope_not_found', 'That unresolved scope was not found.');
      const supported = db.prepare(`SELECT 1 FROM platform_agency_program_relationships p
        JOIN platform_agency_jurisdiction_authorities j
          ON j.agency_id=p.agency_id AND j.jurisdiction_code=p.jurisdiction_code COLLATE NOCASE
          AND (j.program_code IS NULL OR j.program_code=p.program_code COLLATE NOCASE)
        WHERE p.agency_id=? AND p.program_code=? COLLATE NOCASE
          AND p.jurisdiction_code=? COLLATE NOCASE
          AND p.status='recorded' AND j.status='recorded' LIMIT 1`)
        .get(agencyId, scope.program_code, scope.jurisdiction_code);
      if (!supported) {
        fail(409, 'agency_scope_still_unresolved',
          'Record a matching source-backed program role and jurisdiction scope before resolving this review.');
      }
      const result = db.prepare(`UPDATE platform_agency_scope_reviews SET status='resolved',closed_by=?,closed_at=?
        WHERE review_id=? AND agency_id=? AND status='unresolved'`).run(owner.id, at, reviewId, agencyId);
      if (!result.changes) fail(409, 'agency_scope_still_unresolved', 'The unresolved scope changed before it could be closed.');
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event: 'platform.agency_registry.scope_resolved',
        details: { agencyId, reviewId }, at });
      return getRecord(agencyId);
    });
  }

  function publicService(serviceKey) {
    if (typeof serviceKey !== 'string' || !SERVICE_KEY.test(serviceKey)) return null;
    const service = db.prepare(`SELECT s.service_key,s.service_name,s.status AS service_status,
      a.agency_id,a.legal_name,a.display_name
      FROM platform_agency_services s JOIN platform_agency_registry a ON a.agency_id=s.agency_id
      WHERE s.service_key=? COLLATE NOCASE AND s.status='configured' AND a.status='recorded'`).get(serviceKey);
    if (!service) return null;
    const date = today();
    const authorities = db.prepare(`SELECT program_code AS programCode,jurisdiction_code AS jurisdictionCode,
      scope,source_checked_on AS sourceCheckedOn,effective_from AS effectiveFrom,effective_to AS effectiveTo,
      source_url AS sourceUrl,citation,source_quote AS sourceQuote
      FROM platform_agency_jurisdiction_authorities
      WHERE agency_id=? AND status='recorded' AND scope='statewide'
        AND (effective_from IS NULL OR effective_from<=?) AND (effective_to IS NULL OR effective_to>=?)
        AND (program_code IS NULL OR EXISTS (
          SELECT 1 FROM platform_agency_program_relationships p
          WHERE p.agency_id=platform_agency_jurisdiction_authorities.agency_id
            AND p.program_code=platform_agency_jurisdiction_authorities.program_code COLLATE NOCASE
            AND p.jurisdiction_code=platform_agency_jurisdiction_authorities.jurisdiction_code COLLATE NOCASE
            AND p.status='recorded' AND (p.effective_from IS NULL OR p.effective_from<=?)
            AND (p.effective_to IS NULL OR p.effective_to>=?)
        ))
      ORDER BY jurisdiction_code COLLATE NOCASE`).all(service.agency_id, date, date, date, date);
    const programs = db.prepare(`SELECT DISTINCT p.program_code AS programCode,p.jurisdiction_code AS jurisdictionCode,
      p.agency_role AS agencyRole,p.source_checked_on AS sourceCheckedOn,
      p.effective_from AS effectiveFrom,p.effective_to AS effectiveTo,
      p.source_url AS sourceUrl,p.citation,p.source_quote AS sourceQuote
      FROM platform_agency_program_relationships p
      JOIN platform_agency_jurisdiction_authorities j
        ON j.agency_id=p.agency_id AND j.jurisdiction_code=p.jurisdiction_code COLLATE NOCASE
          AND (j.program_code IS NULL OR j.program_code=p.program_code COLLATE NOCASE)
      WHERE p.agency_id=? AND p.status='recorded' AND j.status='recorded' AND j.scope='statewide'
        AND (p.effective_from IS NULL OR p.effective_from<=?) AND (p.effective_to IS NULL OR p.effective_to>=?)
        AND (j.effective_from IS NULL OR j.effective_from<=?) AND (j.effective_to IS NULL OR j.effective_to>=?)
      ORDER BY p.program_code COLLATE NOCASE,p.agency_role`).all(service.agency_id, date, date, date, date);
    if (!authorities.length || !programs.length) return null;
    const unresolvedPrograms = db.prepare(`SELECT DISTINCT program_code AS programCode,
      jurisdiction_code AS jurisdictionCode, source_checked_on AS sourceCheckedOn,
      effective_from AS effectiveFrom, effective_to AS effectiveTo,
      source_url AS sourceUrl, citation, source_quote AS sourceQuote, reason
      FROM platform_agency_scope_reviews
      WHERE agency_id=? AND status='unresolved'
      ORDER BY program_code COLLATE NOCASE`).all(service.agency_id).map((entry) => ({
      ...entry,
      workflowEligible: false,
      interviewRoute: null,
    }));
    const enrichedPrograms = programs.map((program) => {
      const jurisdictionSlug = program.jurisdictionCode.toLowerCase();
      return {
        ...program,
        workflowEligible: true,
        interviewRoute: hasAgencyPack(jurisdictionSlug)
          ? `/agency-services/${service.service_key}/interviews/${program.programCode.toLowerCase()}`
          : null,
      };
    });
    const firstPackJurisdiction = enrichedPrograms
      .map((program) => program.jurisdictionCode.toLowerCase())
      .find((slug) => hasAgencyPack(slug)) ?? null;
    return {
      serviceKey: service.service_key,
      serviceName: service.service_name,
      agencyName: service.display_name,
      legalName: service.legal_name,
      authorityScopes: authorities,
      programs: enrichedPrograms,
      unresolvedPrograms,
      unifiedInterviewRoute: firstPackJurisdiction ? `/interviews/${firstPackJurisdiction}` : null,
    };
  }

  function listPublicServices() {
    const keys = db.prepare(`SELECT s.service_key AS serviceKey
      FROM platform_agency_services s
      JOIN platform_agency_registry a ON a.agency_id=s.agency_id
      WHERE s.status='configured' AND a.status='recorded'
      ORDER BY a.legal_name COLLATE NOCASE`).all();
    return keys.map(({ serviceKey }) => publicService(serviceKey)).filter(Boolean);
  }

  function confirmProgramAuthority(serviceKey, programCode) {
    if (typeof serviceKey !== 'string' || typeof programCode !== 'string'
      || !SERVICE_KEY.test(serviceKey) || !CODE.test(programCode.trim())) return null;
    const service = publicService(serviceKey);
    if (!service) return null;
    const normalized = programCode.trim().toLowerCase();
    const matches = service.programs.filter((program) => program.programCode.toLowerCase() === normalized);
    if (!matches.length) return null;
    return {
      service,
      program: matches[0],
      programRelationships: matches,
      authorityScopes: service.authorityScopes.filter((scope) =>
        !scope.programCode || scope.programCode.toLowerCase() === normalized),
    };
  }

  function activeProgramsForJurisdiction(jurisdictionCode) {
    if (typeof jurisdictionCode !== 'string' || !CODE.test(jurisdictionCode.trim())) {
      return { active: [], unresolved: [] };
    }
    const normalized = jurisdictionCode.trim().toLowerCase();
    const services = listPublicServices();
    const activeByProgram = new Map();
    const unresolved = [];
    for (const service of services) {
      for (const program of service.programs) {
        if (program.jurisdictionCode.toLowerCase() !== normalized) continue;
        const key = program.programCode.toLowerCase();
        if (!activeByProgram.has(key)) {
          activeByProgram.set(key, {
            programCode: key,
            jurisdictionCode: normalized,
            serviceKey: service.serviceKey,
            agencyName: service.agencyName,
            legalName: service.legalName,
            agencyRole: program.agencyRole,
            citation: program.citation,
            sourceUrl: program.sourceUrl,
            sourceQuote: program.sourceQuote,
            sourceCheckedOn: program.sourceCheckedOn,
            effectiveFrom: program.effectiveFrom,
            effectiveTo: program.effectiveTo,
            interviewRoute: program.interviewRoute,
            workflowEligible: true,
          });
        }
      }
      for (const scope of service.unresolvedPrograms ?? []) {
        if (scope.jurisdictionCode.toLowerCase() !== normalized) continue;
        unresolved.push({
          programCode: scope.programCode.toLowerCase(),
          jurisdictionCode: normalized,
          serviceKey: service.serviceKey,
          agencyName: service.agencyName,
          legalName: service.legalName,
          reason: scope.reason,
          citation: scope.citation,
          sourceUrl: scope.sourceUrl,
          workflowEligible: false,
          interviewRoute: null,
        });
      }
    }
    return {
      active: [...activeByProgram.values()].sort((a, b) => a.programCode.localeCompare(b.programCode)),
      unresolved: unresolved.sort((a, b) => a.programCode.localeCompare(b.programCode)),
    };
  }

  function retire(agencyId, clerkId) {
    const owner = requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const at = now();
    return withTransaction(db, () => {
      requireHealthyAudit();
      const record = db.prepare('SELECT status FROM platform_agency_registry WHERE agency_id=?').get(agencyId);
      if (!record) fail(404, 'agency_registry_record_not_found', 'That agency record was not found.');
      if (record.status === 'retired') fail(409, 'agency_registry_record_retired', 'That agency record is already retired.');
      db.prepare(`UPDATE platform_agency_registry SET status='retired',retired_by=?,retired_at=?,updated_by=?,updated_at=?
        WHERE agency_id=?`).run(owner.id, at, owner.id, at, agencyId);
      for (const table of ['platform_agency_program_relationships', 'platform_agency_jurisdiction_authorities', 'platform_agency_rule_attributions']) {
        db.prepare(`UPDATE ${table} SET status='retired',retired_by=?,retired_at=? WHERE agency_id=? AND status='recorded'`)
          .run(owner.id, at, agencyId);
      }
      db.prepare(`UPDATE platform_agency_scope_reviews SET status='withdrawn',closed_by=?,closed_at=?
        WHERE agency_id=? AND status='unresolved'`).run(owner.id, at, agencyId);
      db.prepare(`UPDATE platform_agency_services SET status='retired',retired_by=?,retired_at=?,updated_by=?,updated_at=?
        WHERE agency_id=? AND status<>'retired'`).run(owner.id, at, owner.id, at, agencyId);
      appendAudit(db, { actor: `platform-owner:${owner.id}`, event: 'platform.agency_registry.retired',
        details: { agencyId }, at });
      return getRecord(agencyId);
    });
  }

  return {
    options,
    list,
    agencyServiceSummary,
    create,
    addProgramRelationship,
    addJurisdictionAuthority,
    addRuleAttribution,
    addUnresolvedScope,
    updateService,
    retireProgramRelationship: (agencyId, recordId, clerkId) => changeRelatedStatus(agencyId, recordId, 'program', clerkId),
    retireJurisdictionAuthority: (agencyId, recordId, clerkId) => changeRelatedStatus(agencyId, recordId, 'jurisdiction', clerkId),
    retireRuleAttribution: (agencyId, recordId, clerkId) => changeRelatedStatus(agencyId, recordId, 'rule', clerkId),
    resolveUnresolvedScope,
    publicService,
    listPublicServices,
    confirmProgramAuthority,
    activeProgramsForJurisdiction,
    retire,
  };
}
