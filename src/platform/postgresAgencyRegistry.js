import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withPostgresTransaction } from '../database/postgresPool.js';
import { installedSharedRules } from '../rules/shared/release.js';
import { hasAgencyPack } from '../interviews/agencyPackLoader.js';
import { appendPostgresAudit, verifyPostgresAuditLog } from '../audit/postgresAuditLog.js';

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
  try { url = new URL(value); } catch { fail(400, 'invalid_agency_source', `${label} must be an HTTPS source link.`); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
    fail(400, 'invalid_agency_source', `${label} must be an HTTPS link without embedded credentials.`);
  }
  return url.toString();
}

function evidence(input) {
  exact(input, ['sourceUrl', 'citation', 'quote', 'sourceCheckedOn']);
  if (!nonempty(input.citation, 2000) || !nonempty(input.quote, 20000) || !validDate(input.sourceCheckedOn)) {
    fail(400, 'invalid_agency_source', 'Each relationship needs a citation, exact source excerpt, and date checked.');
  }
  return {
    sourceUrl: httpsUrl(input.sourceUrl, 'Source URL'),
    citation: input.citation.trim(),
    quote: input.quote,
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
  return {
    relationshipId: randomUUID(),
    agencyRole: input.agencyRole,
    programCode: code(input.programCode, 'Program'),
    jurisdictionCode: code(input.jurisdictionCode, 'Jurisdiction'),
    ...effectiveDates(input),
    ...evidence({
      sourceUrl: input.sourceUrl,
      citation: input.citation,
      quote: input.quote,
      sourceCheckedOn: input.sourceCheckedOn,
    }),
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

function validateRuleAttribution(input, release = installedSharedRules()) {
  const fields = ['ruleId', 'programCode', 'jurisdictionCode', 'agencyRole', 'sourceUrl', 'citation', 'quote', 'sourceCheckedOn'];
  const allowed = [...fields, 'effectiveFrom', 'effectiveTo'];
  if (!input || Array.isArray(input) || typeof input !== 'object'
    || Object.keys(input).some((key) => !allowed.includes(key))
    || fields.some((key) => !Object.hasOwn(input, key))) {
    fail(400, 'invalid_agency_registry_input', 'A rule attribution needs a rule ID, role, program, jurisdiction, and source evidence.');
  }
  if (!RULE_ROLES.has(input.agencyRole)) fail(400, 'invalid_agency_role', 'Choose a supported rule-attribution role.');
  const ruleId = code(input.ruleId, 'Rule ID');
  const programCode = code(input.programCode, 'Program');
  const jurisdictionCode = code(input.jurisdictionCode, 'Jurisdiction');
  const rules = release.list({ limit: release.identity.recordCount }).records;
  const matches = rules.filter((record) => record.id.toLocaleLowerCase('en-US') === ruleId.toLocaleLowerCase('en-US'));
  if (matches.length !== 1) fail(400, 'unknown_agency_rule', 'The rule identifier is not present in the installed rule release.');
  if (matches[0].program.toLocaleLowerCase('en-US') !== programCode
    || matches[0].jurisdiction.toLocaleLowerCase('en-US') !== jurisdictionCode) {
    fail(400, 'agency_rule_scope_mismatch', 'The rule identifier, program, and jurisdiction must match the installed rule record.');
  }
  return {
    attributionId: randomUUID(),
    ruleId: matches[0].id,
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
    || fields.some((key) => !Object.hasOwn(input, key))
    || !nonempty(input.reason, 2000)) {
    fail(400, 'invalid_agency_registry_input', 'An unresolved scope needs a program, jurisdiction, reason, and source evidence.');
  }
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

export function createPostgresAgencyRegistry({
  pool,
  requireOwner,
  clock = () => new Date(),
  sharedRuleRelease = installedSharedRules(),
}) {
  const now = () => clock().toISOString();
  const today = () => now().slice(0, 10);

  async function requireHealthyAudit(client = pool) {
    if (!(await verifyPostgresAuditLog(client)).ok) {
      fail(503, 'platform_audit_unavailable', 'Agency registry changes are unavailable because the audit trail needs attention.');
    }
  }

  async function publicService(serviceKey, client = pool) {
    if (typeof serviceKey !== 'string' || !SERVICE_KEY.test(serviceKey)) return null;
    const { rows: serviceRows } = await client.query(
      `SELECT s.service_key, s.service_name, s.status AS service_status,
              a.agency_id, a.legal_name, a.display_name
       FROM platform_agency_services s
       JOIN platform_agency_registry a ON a.agency_id = s.agency_id
       WHERE lower(s.service_key) = lower($1) AND s.status = 'configured' AND a.status = 'recorded'`,
      [serviceKey],
    );
    const service = serviceRows[0];
    if (!service) return null;
    const date = today();
    // One connection runs one query at a time, so these are awaited in turn.
    const { rows: authorities } = await client.query(
        `SELECT program_code AS "programCode", jurisdiction_code AS "jurisdictionCode",
                scope, source_checked_on AS "sourceCheckedOn", effective_from AS "effectiveFrom",
                effective_to AS "effectiveTo", source_url AS "sourceUrl", citation,
                source_quote AS "sourceQuote"
         FROM platform_agency_jurisdiction_authorities j
         WHERE j.agency_id = $1 AND j.status = 'recorded' AND j.scope = 'statewide'
           AND (j.effective_from IS NULL OR j.effective_from <= $2)
           AND (j.effective_to IS NULL OR j.effective_to >= $2)
           AND (j.program_code IS NULL OR EXISTS (
             SELECT 1 FROM platform_agency_program_relationships p
             WHERE p.agency_id = j.agency_id
               AND lower(p.program_code) = lower(j.program_code)
               AND lower(p.jurisdiction_code) = lower(j.jurisdiction_code)
               AND p.status = 'recorded'
               AND (p.effective_from IS NULL OR p.effective_from <= $2)
               AND (p.effective_to IS NULL OR p.effective_to >= $2)
           ))
         ORDER BY lower(j.jurisdiction_code)`,
        [service.agency_id, date],
      );
    const { rows: programs } = await client.query(
        `SELECT DISTINCT p.program_code AS "programCode", p.jurisdiction_code AS "jurisdictionCode",
                p.agency_role AS "agencyRole", p.source_checked_on AS "sourceCheckedOn",
                p.effective_from AS "effectiveFrom", p.effective_to AS "effectiveTo",
                p.source_url AS "sourceUrl", p.citation, p.source_quote AS "sourceQuote"
         FROM platform_agency_program_relationships p
         JOIN platform_agency_jurisdiction_authorities j
           ON j.agency_id = p.agency_id
           AND lower(j.jurisdiction_code) = lower(p.jurisdiction_code)
           AND (j.program_code IS NULL OR lower(j.program_code) = lower(p.program_code))
         WHERE p.agency_id = $1 AND p.status = 'recorded' AND j.status = 'recorded' AND j.scope = 'statewide'
           AND (p.effective_from IS NULL OR p.effective_from <= $2)
           AND (p.effective_to IS NULL OR p.effective_to >= $2)
           AND (j.effective_from IS NULL OR j.effective_from <= $2)
           AND (j.effective_to IS NULL OR j.effective_to >= $2)
         ORDER BY p.program_code, p.agency_role`,
        [service.agency_id, date],
      );
    const { rows: unresolvedRows } = await client.query(
        `SELECT DISTINCT program_code AS "programCode", jurisdiction_code AS "jurisdictionCode",
                source_checked_on AS "sourceCheckedOn", effective_from AS "effectiveFrom",
                effective_to AS "effectiveTo", source_url AS "sourceUrl", citation,
                source_quote AS "sourceQuote", reason
         FROM platform_agency_scope_reviews
         WHERE agency_id = $1 AND status = 'unresolved'
         ORDER BY program_code`,
        [service.agency_id],
      );

    if (!authorities.length || !programs.length) return null;
    const unresolvedPrograms = unresolvedRows.map((entry) => ({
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

  async function listPublicServices() {
    const { rows } = await pool.query(
      `SELECT s.service_key AS "serviceKey"
       FROM platform_agency_services s
       JOIN platform_agency_registry a ON a.agency_id = s.agency_id
       WHERE s.status = 'configured' AND a.status = 'recorded'
       ORDER BY lower(a.legal_name)`,
    );
    const results = await Promise.all(rows.map(({ serviceKey }) => publicService(serviceKey)));
    return results.filter(Boolean);
  }

  async function confirmProgramAuthority(serviceKey, programCode) {
    if (typeof serviceKey !== 'string' || typeof programCode !== 'string'
      || !SERVICE_KEY.test(serviceKey) || !CODE.test(programCode.trim())) return null;
    const service = await publicService(serviceKey);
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

  async function activeProgramsForJurisdiction(jurisdictionCode) {
    if (typeof jurisdictionCode !== 'string' || !CODE.test(jurisdictionCode.trim())) {
      return { active: [], unresolved: [] };
    }
    const normalized = jurisdictionCode.trim().toLowerCase();
    const services = await listPublicServices();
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

  async function getRecord(agencyId, client = pool) {
    const { rows } = await client.query('SELECT * FROM platform_agency_registry WHERE agency_id = $1', [agencyId]);
    const row = rows[0];
    if (!row) return null;
    // One connection runs one query at a time, so these are awaited in turn.
    const { rows: programRelationships } = await client.query('SELECT * FROM platform_agency_program_relationships WHERE agency_id = $1 ORDER BY created_at, relationship_id', [agencyId]);
    const { rows: jurisdictionAuthorities } = await client.query('SELECT * FROM platform_agency_jurisdiction_authorities WHERE agency_id = $1 ORDER BY created_at, authority_id', [agencyId]);
    const { rows: ruleAttributions } = await client.query('SELECT * FROM platform_agency_rule_attributions WHERE agency_id = $1 ORDER BY created_at, attribution_id', [agencyId]);
    const { rows: unresolvedScopes } = await client.query('SELECT * FROM platform_agency_scope_reviews WHERE agency_id = $1 ORDER BY created_at, review_id', [agencyId]);
    const { rows: serviceRows } = await client.query('SELECT * FROM platform_agency_services WHERE agency_id = $1', [agencyId]);
    const agency = rowToAgency(row, {
      programRelationships,
      jurisdictionAuthorities,
      ruleAttributions,
      unresolvedScopes,
      service: serviceRows[0] ?? null,
    });
    if (agency.localService?.status === 'configured' && await publicService(agency.localService.serviceKey, client)) {
      agency.localService.route = `/agency-services/${agency.localService.serviceKey}`;
    }
    return agency;
  }

  async function options(clerkId) {
    await requireOwner(clerkId);
    const release = sharedRuleRelease;
    const catalog = release.list({ limit: release.identity.recordCount });
    const [{ rows: progRows }, { rows: jurRows }] = await Promise.all([
      pool.query(`SELECT DISTINCT program_code FROM platform_agency_program_relationships
        UNION SELECT DISTINCT program_code FROM platform_agency_scope_reviews`),
      pool.query(`SELECT DISTINCT jurisdiction_code FROM platform_agency_program_relationships
        UNION SELECT DISTINCT jurisdiction_code FROM platform_agency_jurisdiction_authorities
        UNION SELECT DISTINCT jurisdiction_code FROM platform_agency_scope_reviews`),
    ]);
    return {
      release: { repository: release.identity.repository, revision: release.identity.revision },
      programs: [...new Set([...catalog.records.map((r) => r.program), ...progRows.map((r) => r.program_code)])]
        .sort((a, b) => a.localeCompare(b)),
      jurisdictions: [...new Set([...catalog.records.map((r) => r.jurisdiction), ...jurRows.map((r) => r.jurisdiction_code)])]
        .sort((a, b) => a.localeCompare(b)),
      roles: [...PROGRAM_ROLES].sort(),
      ruleRoles: [...RULE_ROLES].sort(),
      authorityScopes: [...AUTHORITY_SCOPES].sort(),
    };
  }

  async function list(clerkId, { search = '', status = 'recorded', offset = 0, limit = 50 } = {}) {
    await requireOwner(clerkId);
    if (typeof search !== 'string' || search.length > 200 || /[\u0000-\u001f]/.test(search)
      || !['recorded', 'retired', 'all'].includes(status)
      || !Number.isSafeInteger(offset) || offset < 0
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      fail(400, 'invalid_agency_registry_query', 'Use a bounded search and valid result pagination.');
    }
    const conditions = [];
    const params = [];
    if (status !== 'all') {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }
    if (search.trim()) {
      const escaped = search.trim().replace(/[\\%_]/g, '\\$&');
      params.push(`%${escaped}%`);
      conditions.push(`(legal_name ILIKE $${params.length} ESCAPE '\\' OR display_name ILIKE $${params.length} ESCAPE '\\')`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows: countRows } = await pool.query(`SELECT COUNT(*)::int AS total FROM platform_agency_registry ${where}`, params);
    const total = Number(countRows[0].total);
    params.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT agency_id FROM platform_agency_registry ${where}
       ORDER BY lower(legal_name), agency_id
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const records = await Promise.all(rows.map((row) => getRecord(row.agency_id)));
    return {
      records,
      total,
      offset,
      limit,
      sourceRelease: (await options(clerkId)).release,
    };
  }

  async function agencyServiceSummary(clerkId, runtimes = new Map()) {
    await requireOwner(clerkId);
    if (!(runtimes instanceof Map)) fail(500, 'agency_registry_runtime_unavailable', 'Agency service status could not be checked.');
    const [{ rows: countRows }, { rows: serviceRows }] = await Promise.all([
      pool.query(`SELECT
        COALESCE(SUM(CASE WHEN a.status = 'recorded' THEN 1 ELSE 0 END), 0)::int AS registered,
        COALESCE(SUM(CASE WHEN a.status = 'retired' THEN 1 ELSE 0 END), 0)::int AS retired,
        COALESCE(SUM(CASE WHEN a.status = 'recorded' AND s.status = 'configured' THEN 1 ELSE 0 END), 0)::int AS configured
        FROM platform_agency_registry a
        LEFT JOIN platform_agency_services s ON s.agency_id = a.agency_id`),
      pool.query(`SELECT a.agency_id FROM platform_agency_registry a
        JOIN platform_agency_services s ON s.agency_id = a.agency_id
        WHERE a.status = 'recorded' AND s.status = 'configured'`),
    ]);
    const counts = countRows[0];
    const configuredAgencyIds = serviceRows.map((row) => row.agency_id);
    const configuredSet = new Set(configuredAgencyIds);
    const servicesWithoutAgencyRecord = [...runtimes.keys()].filter((agencyId) => !configuredSet.has(agencyId)).length;
    const configuredWithoutManager = [...runtimes.values()]
      .filter((runtime) => configuredSet.has(runtime.agencyId) && !runtime.staffAuth?.hasOwner?.())
      .map((runtime) => ({ agencyId: runtime.agencyId, displayName: runtime.profile?.displayName ?? runtime.agencyId }));
    return {
      registeredCount: Number(counts.registered),
      retiredCount: Number(counts.retired),
      configuredAgencyServiceCount: Number(counts.configured),
      configuredAgencyIds,
      servicesWithoutAgencyRecord,
      configuredWithoutManager,
    };
  }

  async function create(input, clerkId) {
    const owner = await requireOwner(clerkId);
    const fields = ['legalName', 'displayName', 'identitySourceUrl', 'identityCitation', 'identityQuote', 'identityCheckedOn'];
    exact(input, fields);
    if (!nonempty(input.legalName, 200) || !nonempty(input.displayName, 200)
      || !nonempty(input.identityCitation, 2000) || !nonempty(input.identityQuote, 20000)
      || !validDate(input.identityCheckedOn)) {
      fail(400, 'invalid_agency_registry_input', 'Provide a legal name, display name, and source identity evidence.');
    }
    const sourceUrl = httpsUrl(input.identitySourceUrl, 'Identity source URL');
    const agencyId = randomUUID();
    const at = now();
    try {
      return await withPostgresTransaction(pool, async (client) => {
        await requireHealthyAudit(client);
        const { rows } = await client.query(
          `INSERT INTO platform_agency_registry (
            agency_id, legal_name, display_name, identity_source_url, identity_citation, identity_quote,
            identity_checked_on, status, created_by, created_at, updated_by, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'recorded', $8, $9, $8, $9)
          ON CONFLICT DO NOTHING
          RETURNING agency_id`,
          [agencyId, input.legalName.trim(), input.displayName.trim(), sourceUrl, input.identityCitation.trim(), input.identityQuote, input.identityCheckedOn, owner.id, at],
        );
        if (rows.length === 0) {
          fail(409, 'agency_registry_record_exists', 'That agency identity is already recorded. Add scope to its existing record.');
        }
        await appendPostgresAudit(client, {
          actor: `platform-owner:${owner.id}`,
          event: 'platform.agency_registry.created',
          details: { agencyId },
          at,
        });
        return getRecord(agencyId, client);
      });
    } catch (error) {
      if (error?.code === '23505' && error?.constraint === 'platform_agency_registry_unique_active_name') {
        fail(409, 'agency_registry_record_exists', 'That agency identity is already recorded. Add scope to its existing record.');
      }
      throw error;
    }
  }

  async function addProgramRelationship(agencyId, input, clerkId) {
    const owner = await requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const rel = validateProgramRelationship(input);
    const at = now();
    return withPostgresTransaction(pool, async (client) => {
      await requireHealthyAudit(client);
      const { rows } = await client.query('SELECT status FROM platform_agency_registry WHERE agency_id = $1', [agencyId]);
      if (!rows[0]) fail(404, 'agency_registry_record_not_found', 'That agency record was not found.');
      if (rows[0].status === 'retired') fail(409, 'agency_registry_record_retired', 'Retired agency records cannot be edited.');
      const { rows: duplicates } = await client.query(
        `SELECT 1 FROM platform_agency_program_relationships
         WHERE agency_id = $1 AND agency_role = $2 AND lower(program_code) = lower($3)
           AND lower(jurisdiction_code) = lower($4) AND status = 'recorded'`,
        [agencyId, rel.agencyRole, rel.programCode, rel.jurisdictionCode],
      );
      if (duplicates.length > 0) {
        fail(409, 'agency_program_relationship_exists', 'That source-backed relationship is already recorded.');
      }
      await client.query(
        `INSERT INTO platform_agency_program_relationships (
          relationship_id, agency_id, agency_role, program_code, jurisdiction_code, source_checked_on,
          effective_from, effective_to, source_url, citation, source_quote, status, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'recorded', $12, $13)`,
        [rel.relationshipId, agencyId, rel.agencyRole, rel.programCode, rel.jurisdictionCode, rel.sourceCheckedOn,
          rel.effectiveFrom, rel.effectiveTo, rel.sourceUrl, rel.citation, rel.quote, owner.id, at],
      );
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.program_added',
        details: { agencyId, relationshipId: rel.relationshipId },
        at,
      });
      return getRecord(agencyId, client);
    });
  }

  async function addJurisdictionAuthority(agencyId, input, clerkId) {
    const owner = await requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const auth = validateJurisdictionAuthority(input);
    const at = now();
    return withPostgresTransaction(pool, async (client) => {
      await requireHealthyAudit(client);
      const { rows } = await client.query('SELECT status FROM platform_agency_registry WHERE agency_id = $1', [agencyId]);
      if (!rows[0]) fail(404, 'agency_registry_record_not_found', 'That agency record was not found.');
      if (rows[0].status === 'retired') fail(409, 'agency_registry_record_retired', 'Retired agency records cannot be edited.');
      const { rows: duplicates } = await client.query(
        `SELECT 1 FROM platform_agency_jurisdiction_authorities
         WHERE agency_id = $1 AND lower(jurisdiction_code) = lower($2)
           AND lower(COALESCE(program_code, '')) = lower(COALESCE($3, ''))
           AND scope = $4 AND status = 'recorded'`,
        [agencyId, auth.jurisdictionCode, auth.programCode, auth.scope],
      );
      if (duplicates.length > 0) {
        fail(409, 'agency_jurisdiction_authority_exists', 'That jurisdiction scope is already recorded.');
      }
      await client.query(
        `INSERT INTO platform_agency_jurisdiction_authorities (
          authority_id, agency_id, program_code, jurisdiction_code, scope, source_checked_on,
          effective_from, effective_to, source_url, citation, source_quote, status, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'recorded', $12, $13)`,
        [auth.authorityId, agencyId, auth.programCode, auth.jurisdictionCode, auth.scope, auth.sourceCheckedOn,
          auth.effectiveFrom, auth.effectiveTo, auth.sourceUrl, auth.citation, auth.quote, owner.id, at],
      );
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.jurisdiction_added',
        details: { agencyId, authorityId: auth.authorityId },
        at,
      });
      return getRecord(agencyId, client);
    });
  }

  async function addRuleAttribution(agencyId, input, clerkId) {
    const owner = await requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const attr = validateRuleAttribution(input, sharedRuleRelease);
    const at = now();
    return withPostgresTransaction(pool, async (client) => {
      await requireHealthyAudit(client);
      const { rows } = await client.query('SELECT status FROM platform_agency_registry WHERE agency_id = $1', [agencyId]);
      if (!rows[0]) fail(404, 'agency_registry_record_not_found', 'That agency record was not found.');
      if (rows[0].status === 'retired') fail(409, 'agency_registry_record_retired', 'Retired agency records cannot be edited.');
      const { rows: duplicates } = await client.query(
        `SELECT 1 FROM platform_agency_rule_attributions
         WHERE agency_id = $1 AND lower(rule_id) = lower($2) AND lower(program_code) = lower($3)
           AND lower(jurisdiction_code) = lower($4) AND agency_role = $5 AND status = 'recorded'`,
        [agencyId, attr.ruleId, attr.programCode, attr.jurisdictionCode, attr.agencyRole],
      );
      if (duplicates.length > 0) {
        fail(409, 'agency_rule_attribution_exists', 'That source-backed rule attribution is already recorded.');
      }
      await client.query(
        `INSERT INTO platform_agency_rule_attributions (
          attribution_id, agency_id, rule_id, program_code, jurisdiction_code, agency_role, source_checked_on,
          effective_from, effective_to, source_url, citation, source_quote, status, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'recorded', $13, $14)`,
        [attr.attributionId, agencyId, attr.ruleId, attr.programCode, attr.jurisdictionCode, attr.agencyRole,
          attr.sourceCheckedOn, attr.effectiveFrom, attr.effectiveTo, attr.sourceUrl, attr.citation, attr.quote, owner.id, at],
      );
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.rule_attribution_added',
        details: { agencyId, attributionId: attr.attributionId },
        at,
      });
      return getRecord(agencyId, client);
    });
  }

  async function addUnresolvedScope(agencyId, input, clerkId) {
    const owner = await requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const scope = validateUnresolvedScope(input);
    const at = now();
    return withPostgresTransaction(pool, async (client) => {
      await requireHealthyAudit(client);
      const { rows } = await client.query('SELECT status FROM platform_agency_registry WHERE agency_id = $1', [agencyId]);
      if (!rows[0]) fail(404, 'agency_registry_record_not_found', 'That agency record was not found.');
      if (rows[0].status === 'retired') fail(409, 'agency_registry_record_retired', 'Retired agency records cannot be edited.');
      await client.query(
        `INSERT INTO platform_agency_scope_reviews (
          review_id, agency_id, program_code, jurisdiction_code, source_checked_on, effective_from, effective_to,
          source_url, citation, source_quote, reason, status, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'unresolved', $12, $13)`,
        [scope.reviewId, agencyId, scope.programCode, scope.jurisdictionCode, scope.sourceCheckedOn,
          scope.effectiveFrom, scope.effectiveTo, scope.sourceUrl, scope.citation, scope.quote, scope.reason, owner.id, at],
      );
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.unresolved_scope_added',
        details: { agencyId, reviewId: scope.reviewId },
        at,
      });
      return getRecord(agencyId, client);
    });
  }

  async function updateService(agencyId, input, clerkId) {
    const owner = await requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    exact(input, ['serviceKey', 'serviceName', 'status']);
    if (typeof input.serviceKey !== 'string' || !SERVICE_KEY.test(input.serviceKey)
      || !nonempty(input.serviceName, 200)
      || !['configured', 'unavailable', 'retired'].includes(input.status)) {
      fail(400, 'invalid_agency_service', 'Provide a valid service key, name, and status.');
    }
    const at = now();
    return withPostgresTransaction(pool, async (client) => {
      await requireHealthyAudit(client);
      const { rows: agencyRows } = await client.query('SELECT status FROM platform_agency_registry WHERE agency_id = $1', [agencyId]);
      if (!agencyRows[0]) fail(404, 'agency_registry_record_not_found', 'That agency record was not found.');
      if (agencyRows[0].status === 'retired') fail(409, 'agency_registry_record_retired', 'Retired agency records cannot be edited.');
      const { rows: existingRows } = await client.query('SELECT * FROM platform_agency_services WHERE agency_id = $1', [agencyId]);
      const existing = existingRows[0];
      const { rows: keyRows } = await client.query(
        'SELECT agency_id FROM platform_agency_services WHERE lower(service_key) = lower($1) AND agency_id <> $2',
        [input.serviceKey, agencyId],
      );
      if (keyRows.length > 0) {
        fail(409, 'agency_service_key_exists', 'That service key already belongs to another agency.');
      }
      if (existing) {
        await client.query(
          `INSERT INTO platform_agency_service_history (history_id, service_id, service_key, service_name, status, replaced_by, replaced_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [randomUUID(), existing.service_id, existing.service_key, existing.service_name, existing.status, owner.id, at],
        );
        await client.query(
          `UPDATE platform_agency_services
           SET service_key = $1, service_name = $2, status = $3, updated_by = $4, updated_at = $5,
               retired_by = CASE WHEN $3 = 'retired' THEN $4 ELSE NULL END,
               retired_at = CASE WHEN $3 = 'retired' THEN $5 ELSE NULL END
           WHERE service_id = $6`,
          [input.serviceKey.toLowerCase(), input.serviceName.trim(), input.status, owner.id, at, existing.service_id],
        );
      } else {
        await client.query(
          `INSERT INTO platform_agency_services (
            service_id, agency_id, service_key, service_name, service_kind, status,
            created_by, created_at, updated_by, updated_at
          ) VALUES ($1, $2, $3, $4, 'local_registry_service', $5, $6, $7, $6, $7)`,
          [randomUUID(), agencyId, input.serviceKey.toLowerCase(), input.serviceName.trim(), input.status, owner.id, at],
        );
      }
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.service_updated',
        details: { agencyId, serviceKey: input.serviceKey.toLowerCase(), status: input.status },
        at,
      });
      return getRecord(agencyId, client);
    });
  }

  async function retireRelated(agencyId, recordId, kind, clerkId) {
    const owner = await requireOwner(clerkId);
    if (!ID.test(agencyId) || !ID.test(recordId)) fail(400, 'invalid_agency_id', 'Choose a valid agency and record.');
    const map = {
      program: { table: 'platform_agency_program_relationships', idCol: 'relationship_id', event: 'platform.agency_registry.program_retired' },
      jurisdiction: { table: 'platform_agency_jurisdiction_authorities', idCol: 'authority_id', event: 'platform.agency_registry.jurisdiction_retired' },
      rule: { table: 'platform_agency_rule_attributions', idCol: 'attribution_id', event: 'platform.agency_registry.rule_attribution_retired' },
    }[kind];
    const at = now();
    return withPostgresTransaction(pool, async (client) => {
      await requireHealthyAudit(client);
      const res = await client.query(
        `UPDATE ${map.table} SET status = 'retired', retired_by = $1, retired_at = $2
         WHERE ${map.idCol} = $3 AND agency_id = $4 AND status = 'recorded'`,
        [owner.id, at, recordId, agencyId],
      );
      if ((res.rowCount ?? 0) === 0) fail(404, 'agency_registry_record_not_found', 'That active agency relationship was not found.');
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: map.event,
        details: { agencyId, recordId },
        at,
      });
      return getRecord(agencyId, client);
    });
  }

  async function resolveUnresolvedScope(agencyId, reviewId, clerkId) {
    const owner = await requireOwner(clerkId);
    if (!ID.test(agencyId) || !ID.test(reviewId)) fail(400, 'invalid_agency_id', 'Choose a valid agency and scope note.');
    const at = now();
    return withPostgresTransaction(pool, async (client) => {
      await requireHealthyAudit(client);
      const { rows } = await client.query(
        `SELECT * FROM platform_agency_scope_reviews
         WHERE review_id = $1 AND agency_id = $2 AND status = 'unresolved'`,
        [reviewId, agencyId],
      );
      const scope = rows[0];
      if (!scope) fail(404, 'agency_scope_review_not_found', 'That unresolved scope review was not found.');
      const { rows: supported } = await client.query(
        `SELECT 1 FROM platform_agency_program_relationships p
         JOIN platform_agency_jurisdiction_authorities j
           ON j.agency_id = p.agency_id AND lower(j.jurisdiction_code) = lower(p.jurisdiction_code)
           AND (j.program_code IS NULL OR lower(j.program_code) = lower(p.program_code))
         WHERE p.agency_id = $1 AND lower(p.program_code) = lower($2) AND lower(p.jurisdiction_code) = lower($3)
           AND p.status = 'recorded' AND j.status = 'recorded'`,
        [agencyId, scope.program_code, scope.jurisdiction_code],
      );
      if (supported.length === 0) {
        fail(409, 'agency_scope_still_unresolved', 'Record a matching source-backed program role and jurisdiction scope before resolving this review.');
      }
      await client.query(
        `UPDATE platform_agency_scope_reviews SET status = 'resolved', closed_by = $1, closed_at = $2
         WHERE review_id = $3 AND agency_id = $4 AND status = 'unresolved'`,
        [owner.id, at, reviewId, agencyId],
      );
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.scope_resolved',
        details: { agencyId, reviewId },
        at,
      });
      return getRecord(agencyId, client);
    });
  }

  async function retire(agencyId, clerkId) {
    const owner = await requireOwner(clerkId);
    if (!ID.test(agencyId)) fail(400, 'invalid_agency_id', 'Choose a valid agency record.');
    const at = now();
    return withPostgresTransaction(pool, async (client) => {
      await requireHealthyAudit(client);
      const { rows } = await client.query('SELECT status FROM platform_agency_registry WHERE agency_id = $1', [agencyId]);
      if (!rows[0]) fail(404, 'agency_registry_record_not_found', 'That agency record was not found.');
      if (rows[0].status === 'retired') fail(409, 'agency_registry_record_retired', 'That agency record is already retired.');
      await client.query(
        `UPDATE platform_agency_registry SET status = 'retired', retired_by = $1, retired_at = $2, updated_by = $1, updated_at = $2
         WHERE agency_id = $3`,
        [owner.id, at, agencyId],
      );
      for (const table of ['platform_agency_program_relationships', 'platform_agency_jurisdiction_authorities', 'platform_agency_rule_attributions']) {
        await client.query(
          `UPDATE ${table} SET status = 'retired', retired_by = $1, retired_at = $2 WHERE agency_id = $3 AND status = 'recorded'`,
          [owner.id, at, agencyId],
        );
      }
      await client.query(
        `UPDATE platform_agency_scope_reviews SET status = 'withdrawn', closed_by = $1, closed_at = $2
         WHERE agency_id = $3 AND status = 'unresolved'`,
        [owner.id, at, agencyId],
      );
      await client.query(
        `UPDATE platform_agency_services SET status = 'retired', retired_by = $1, retired_at = $2, updated_by = $1, updated_at = $2
         WHERE agency_id = $3 AND status <> 'retired'`,
        [owner.id, at, agencyId],
      );
      await appendPostgresAudit(client, {
        actor: `platform-owner:${owner.id}`,
        event: 'platform.agency_registry.retired',
        details: { agencyId },
        at,
      });
      return getRecord(agencyId, client);
    });
  }

  return Object.freeze({
    sharedRuleRelease,
    options,
    list,
    agencyServiceSummary,
    create,
    addProgramRelationship,
    addJurisdictionAuthority,
    addRuleAttribution,
    addUnresolvedScope,
    updateService,
    retireProgramRelationship: (agencyId, recordId, clerkId) => retireRelated(agencyId, recordId, 'program', clerkId),
    retireJurisdictionAuthority: (agencyId, recordId, clerkId) => retireRelated(agencyId, recordId, 'jurisdiction', clerkId),
    retireRuleAttribution: (agencyId, recordId, clerkId) => retireRelated(agencyId, recordId, 'rule', clerkId),
    resolveUnresolvedScope,
    publicService,
    listPublicServices,
    confirmProgramAuthority,
    activeProgramsForJurisdiction,
    retire,
  });
}
