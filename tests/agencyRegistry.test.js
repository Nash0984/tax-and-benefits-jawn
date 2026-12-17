import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyPostgresAuditLog } from '../src/audit/postgresAuditLog.js';
import { installedSharedRules } from '../src/rules/shared/release.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';
import { startTestServer } from './helpers/startTestServer.js';

const OWNER = 'user_AgencyRegistryOwner';
const CHECKED_ON = '2026-12-08';

async function platformWithOwner(t) {
  const fixture = await createPostgresPlatformFixture();
  t.after(fixture.close);
  const { platform } = fixture;
  const setup = await platform.issueSetup();
  await platform.claim({ code: setup.code }, OWNER);
  return { fixture, pool: fixture.pool, platform };
}

function sourceEvidence(overrides = {}) {
  return {
    sourceUrl: 'https://example.invalid/official-program',
    citation: 'Fixture authority publication',
    quote: 'The fixture authority supports this program scope.',
    sourceCheckedOn: CHECKED_ON,
    ...overrides,
  };
}

function agencyIdentity(overrides = {}) {
  return {
    legalName: 'Example Pennsylvania Agency',
    displayName: 'Example Agency',
    identitySourceUrl: 'https://example.invalid/agency',
    identityCitation: 'Fixture agency directory',
    identityQuote: 'Example Pennsylvania Agency',
    identityCheckedOn: CHECKED_ON,
    ...overrides,
  };
}

async function seededAgency(platform, legalName) {
  const records = (await platform.listAgencyRegistry(OWNER, { status: 'all', limit: 100 })).records;
  const record = records.find((agency) => agency.legalName.toLocaleLowerCase('en-US')
    === legalName.toLocaleLowerCase('en-US'));
  assert.ok(record, `expected seeded agency ${legalName}`);
  return record;
}

test('database migration records one identity per supported agency with source-backed scopes', async (t) => {
  const { fixture, pool, platform } = await platformWithOwner(t);
    const { records, total } = await platform.listAgencyRegistry(OWNER, { status: 'all', limit: 100 });
    assert.equal(total, 5);
    assert.deepEqual(records.map((record) => record.legalName).sort(), [
      'Pennsylvania Department of Aging',
      'Pennsylvania Department of Health',
      'Pennsylvania Department of Human Services',
      'Pennsylvania Department of Labor & Industry',
      'Pennsylvania Department of Revenue',
    ].sort());
    for (const table of ['platform_agency_services', 'platform_agency_registry']) {
      const { rows } = await pool.query(`SELECT COUNT(*)::int AS count FROM ${table}`);
      assert.equal(rows[0].count, 5);
    }
    const { rows: attributions } = await pool.query('SELECT COUNT(*)::int AS count FROM platform_agency_rule_attributions');
    assert.equal(attributions[0].count, 1);

    for (const table of [
      'platform_agency_registry',
      'platform_agency_program_relationships',
      'platform_agency_jurisdiction_authorities',
      'platform_agency_rule_attributions',
      'platform_agency_identity_history',
    ]) {
      const { rows: columnRows } = await pool.query(
        'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1',
        [table],
      );
      const columns = columnRows.map((column) => column.column_name);
      assert.ok(!columns.includes('identity_quote_sha256') && !columns.includes('source_quote_sha256'),
        `${table} should not store bespoke quote checksum columns`);
    }

    for (const agency of records) {
      assert.equal(agency.localService.agencyId, agency.agencyId);
      assert.match(agency.localService.serviceKey, /^pa-/);
      assert.equal(agency.status, 'recorded');
      assert.equal(Object.hasOwn(agency.identityEvidence, 'quoteSha256'), false);
      for (const relationship of [...agency.programRelationships, ...agency.jurisdictionAuthorities]) {
        assert.ok(relationship.sourceUrl.startsWith('https://'));
        assert.ok(relationship.citation.length > 0);
        assert.ok(relationship.sourceQuote.length > 0);
        assert.equal(Object.hasOwn(relationship, 'sourceQuoteSha256'), false);
        assert.match(relationship.sourceCheckedOn, /^\d{4}-\d{2}-\d{2}$/);
        if (relationship.effectiveFrom) assert.match(relationship.effectiveFrom, /^\d{4}-\d{2}-\d{2}$/);
        if (relationship.effectiveTo) assert.match(relationship.effectiveTo, /^\d{4}-\d{2}-\d{2}$/);
      }
      const service = await platform.agencyRegistry.publicService(agency.localService.serviceKey.toUpperCase());
      assert.equal(service.legalName, agency.legalName);
      assert.ok(service.authorityScopes.length > 0);
      assert.ok(service.programs.length > 0);
      for (const program of service.programs) {
        assert.ok(service.authorityScopes.some((authority) => authority.jurisdictionCode.toLowerCase()
          === program.jurisdictionCode.toLowerCase()
          && (authority.programCode == null || authority.programCode.toLowerCase() === program.programCode.toLowerCase())));
      }
    }

    const humanServices = await seededAgency(platform, 'Pennsylvania Department of Human Services');
    assert.deepEqual(humanServices.programRelationships.map((item) => item.programCode).sort(), [
      'child-care-assistance-ccdf', 'child-welfare', 'chip', 'liheap', 'medicaid', 'snap', 'summer-ebt', 'tanf',
    ]);
    assert.ok(humanServices.programRelationships.some((item) => item.agencyRole === 'oversight_authority'));
    assert.ok(humanServices.programRelationships.some((item) => item.programCode === 'chip'
      && item.agencyRole === 'program_administrator' && item.effectiveFrom === '2015-12-20'));
    assert.ok(humanServices.programRelationships.some((item) => item.programCode === 'child-care-assistance-ccdf'
      && item.agencyRole === 'program_administrator' && item.effectiveFrom === '2023-12-16'));
    assert.equal(humanServices.unresolvedScopes.length, 0);
    const dhsPublicPrograms = (await platform.agencyRegistry.publicService('PA-DHS')).programs
      .map((item) => item.programCode).sort();
    assert.deepEqual(dhsPublicPrograms, [
      'child-care-assistance-ccdf', 'child-welfare', 'chip', 'liheap', 'medicaid', 'snap', 'summer-ebt', 'tanf',
    ]);

    const health = await seededAgency(platform, 'Pennsylvania Department of Health');
    assert.ok(health.programRelationships.some((item) => item.programCode === 'wic' && item.effectiveFrom === '2025-06-23'));
    assert.deepEqual(health.ruleAttributions.map((item) => ({
      ruleId: item.ruleId,
      programCode: item.programCode,
      jurisdictionCode: item.jurisdictionCode,
      agencyRole: item.agencyRole,
      effectiveFrom: item.effectiveFrom,
      sourceUrl: item.sourceUrl,
      citation: item.citation,
      sourceQuote: item.sourceQuote,
    })), [{
      ruleId: 'fr-pa-wic-chip-adjunct-eligibility',
      programCode: 'wic',
      jurisdictionCode: 'pa',
      agencyRole: 'rule_issuer',
      effectiveFrom: '2025-06-23',
      sourceUrl: 'https://wic.health.pa.gov/pawic/documents/PoliciesAndProcedures/3.06%20Program%20Eligibility.pdf',
      citation: 'Pennsylvania WIC Policy Manual, Policy 3.06, Program Eligibility, Section C.5.h (effective June 23, 2025)',
      sourceQuote: 'Children’s Health Insurance Program (CHIP) does not make a participant or family adjunctively eligible.',
    }]);

    const aging = await seededAgency(platform, 'Pennsylvania Department of Aging');
    const pace = aging.programRelationships.find((item) => item.programCode === 'pace');
    assert.equal(pace.agencyRole, 'oversight_authority');
    assert.match(pace.sourceQuote, /daily operations are administered by Prime Therapeutics/);
    assert.deepEqual(aging.programRelationships.map((item) => item.programCode).sort(), [
      'caregiver-support', 'options', 'pa-medi', 'pace', 'pace-clearinghouse', 'pacenet',
    ]);
    assert.ok(aging.programRelationships.some((item) => item.programCode === 'options'
      && item.agencyRole === 'oversight_authority' && item.effectiveFrom === '2015-01-01'));
    assert.ok(aging.programRelationships.some((item) => item.programCode === 'caregiver-support'
      && item.agencyRole === 'program_administrator' && item.effectiveFrom === '1992-07-11'));
    assert.ok(aging.programRelationships.some((item) => item.programCode === 'pacenet'
      && item.agencyRole === 'program_administrator' && item.effectiveFrom === '2006-07-07'));
    assert.equal(aging.unresolvedScopes.length, 0);
    assert.deepEqual((await platform.agencyRegistry.publicService('PA-AGING')).programs
      .map((item) => item.programCode).sort(), [
      'caregiver-support', 'options', 'pa-medi', 'pace', 'pace-clearinghouse', 'pacenet',
    ]);

    const revenue = await seededAgency(platform, 'Pennsylvania Department of Revenue');
    assert.ok(revenue.programRelationships.some((item) => item.programCode === 'wptc'));
    assert.ok(revenue.programRelationships.some((item) => item.programCode === 'ptrr'));
    assert.ok(revenue.jurisdictionAuthorities.every((item) => item.programCode));
    assert.deepEqual(revenue.programRelationships.map((item) => item.programCode).sort(), [
      'child-dependent-care-credit', 'ptrr', 'tax-forgiveness', 'tax-pa40', 'wptc',
    ]);
    assert.deepEqual((await platform.agencyRegistry.publicService('PA-REVENUE')).programs
      .map((item) => item.programCode).sort(), [
      'child-dependent-care-credit', 'ptrr', 'tax-forgiveness', 'tax-pa40', 'wptc',
    ]);

    const labor = await seededAgency(platform, 'Pennsylvania Department of Labor & Industry');
    assert.ok(labor.programRelationships.some((item) => item.programCode === 'unemployment-insurance'));
});

test('agency and relationship identifiers match case-insensitively and reject duplicates', async (t) => {
    const { platform } = await platformWithOwner(t);
    const health = await seededAgency(platform, 'Pennsylvania Department of Health');
    await assert.rejects(platform.createAgencyRegistryRecord(agencyIdentity({
      legalName: 'pENNSYLVANIA dEPARTMENT OF hEALTH',
    }), OWNER), { code: 'agency_registry_record_exists' });

    const snap = (await seededAgency(platform, 'Pennsylvania Department of Human Services'))
      .programRelationships.find((item) => item.programCode === 'snap');
    await assert.rejects(platform.addAgencyProgramRelationship(
      (await seededAgency(platform, 'Pennsylvania Department of Human Services')).agencyId,
      {
        agencyRole: snap.agencyRole,
        programCode: 'SNAP',
        jurisdictionCode: 'PA',
        ...sourceEvidence({ quote: 'A duplicate source statement.' }),
      },
      OWNER,
    ), { code: 'agency_program_relationship_exists' });

    await assert.rejects(platform.updateAgencyService(health.agencyId, {
      serviceKey: 'PA-DHS',
      serviceName: 'A conflicting key',
      status: 'configured',
    }, OWNER), { code: 'agency_service_key_exists' });
});

test('local service routes require a matching active program role and jurisdiction scope', async (t) => {
    const { pool, platform } = await platformWithOwner(t);
    const created = await platform.createAgencyRegistryRecord(agencyIdentity(), OWNER);
    const serviceInput = {
      serviceKey: 'example-service',
      serviceName: 'Example local service',
      status: 'configured',
    };
    let record = await platform.updateAgencyService(created.agencyId, serviceInput, OWNER);
    assert.equal(record.localService.route, null);
    assert.equal(await platform.agencyRegistry.publicService('example-service'), null);

    const programRelationship = {
      agencyRole: 'program_administrator',
      programCode: 'snap',
      jurisdictionCode: 'pa',
      ...sourceEvidence(),
    };
    record = await platform.addAgencyProgramRelationship(created.agencyId, programRelationship, OWNER);
    assert.equal(record.localService.route, null);

    await platform.addAgencyJurisdictionAuthority(created.agencyId, {
      programCode: 'medicaid',
      jurisdictionCode: 'pa',
      scope: 'statewide',
      ...sourceEvidence({ quote: 'The fixture agency has statewide authority for a different program.' }),
    }, OWNER);
    assert.equal(await platform.agencyRegistry.publicService('example-service'), null);

    record = await platform.addAgencyJurisdictionAuthority(created.agencyId, {
      programCode: 'SNAP',
      jurisdictionCode: 'PA',
      scope: 'statewide',
      ...sourceEvidence({ quote: 'The fixture agency has statewide authority for SNAP.' }),
    }, OWNER);
    assert.equal(record.localService.route, '/agency-services/example-service');
    const publicService = await platform.agencyRegistry.publicService('EXAMPLE-SERVICE');
    assert.equal(publicService.legalName, created.legalName);
    assert.deepEqual(publicService.programs.map((item) => item.programCode), ['snap']);
    assert.equal(publicService.authorityScopes.length, 1);

    const jurisdiction = record.jurisdictionAuthorities.find((item) => item.programCode === 'snap');
    record = await platform.retireAgencyJurisdictionAuthority(created.agencyId, jurisdiction.authorityId, OWNER);
    assert.equal(record.localService.route, null);
    assert.equal(await platform.agencyRegistry.publicService('example-service'), null);

    await platform.updateAgencyService(created.agencyId, { ...serviceInput, status: 'unavailable' }, OWNER);
    assert.equal(await platform.agencyRegistry.publicService('example-service'), null);
    const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM platform_agency_service_history');
    assert.equal(rows[0].count, 1);
});

test('rule attribution accepts only a matching installed rule and stays separate from program roles', async (t) => {
    const { platform } = await platformWithOwner(t);
    const agency = await seededAgency(platform, 'Pennsylvania Department of Human Services');
    const installed = await platform.agencyRegistry.publicService('pa-dhs');
    assert.ok(installed);
    const release = installedSharedRules();
    const rules = release.list({ limit: release.identity.recordCount }).records
      .filter((record) => record.program.toLowerCase() === 'snap'
      && record.jurisdiction.toLowerCase() === 'pa');
    assert.ok(rules.length > 0);
    const rule = rules[0];
    const attributionInput = {
      ruleId: rule.id.toUpperCase(),
      programCode: 'SNAP',
      jurisdictionCode: 'PA',
      agencyRole: 'state_agency',
      ...sourceEvidence({ quote: 'The fixture publication names this agency role for the installed rule.' }),
    };
    const updated = await platform.addAgencyRuleAttribution(agency.agencyId, attributionInput, OWNER);
    assert.equal(updated.ruleAttributions.length, 1);
    assert.equal(updated.programRelationships.length, agency.programRelationships.length);
    assert.equal(updated.ruleAttributions[0].ruleId, rule.id);

    await assert.rejects(platform.addAgencyRuleAttribution(agency.agencyId, {
      ...attributionInput,
      ruleId: rule.id,
      programCode: 'medicaid',
    }, OWNER), { code: 'agency_rule_scope_mismatch' });
});

test('unresolved scope can close only after matching source-backed role and authority records exist', async (t) => {
    const { pool, platform } = await platformWithOwner(t);
    const agency = await platform.createAgencyRegistryRecord(agencyIdentity(), OWNER);
    const evidence = sourceEvidence();
    let record = await platform.addAgencyUnresolvedScope(agency.agencyId, {
      programCode: 'snap',
      jurisdictionCode: 'pa',
      ...evidence,
      reason: 'The cited source does not establish the agency role.',
    }, OWNER);
    const review = record.unresolvedScopes[0];
    await assert.rejects(platform.resolveAgencyUnresolvedScope(agency.agencyId, review.reviewId, OWNER),
      { code: 'agency_scope_still_unresolved' });

    await platform.addAgencyProgramRelationship(agency.agencyId, {
      agencyRole: 'program_administrator',
      programCode: 'snap',
      jurisdictionCode: 'pa',
      ...sourceEvidence({ quote: 'The fixture publication identifies the program role.' }),
    }, OWNER);
    record = await platform.addAgencyJurisdictionAuthority(agency.agencyId, {
      programCode: 'snap',
      jurisdictionCode: 'pa',
      scope: 'statewide',
      ...sourceEvidence({ quote: 'The fixture publication identifies statewide scope.' }),
    }, OWNER);
    record = await platform.resolveAgencyUnresolvedScope(agency.agencyId, review.reviewId, OWNER);
    assert.equal(record.unresolvedScopes[0].status, 'resolved');
    assert.equal((await verifyPostgresAuditLog(pool)).ok, true);
});

test('public entry stays open, agency routes are scoped, and owner APIs require an owner', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(fixture.close);
  const { platform } = fixture;
  const setup = await platform.issueSetup();
  await platform.claim({ code: setup.code }, OWNER);
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
  });
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  t.after(async () => { await app.close(); });

  assert.equal((await app.call('/')).status, 200);
  assert.equal((await app.call('/agency-services/pa-dhs')).status, 200);
  assert.equal((await app.call('/agency-services/PA-DHS')).status, 200);
  assert.equal((await app.call('/agency-services/not-configured')).status, 404);
  assert.equal((await app.call('/api/agency-services/pa-dhs')).status, 200);
  assert.equal((await app.call('/api/agency-services/PA-DHS')).status, 200);
  assert.equal((await app.call('/api/agency-services/not-configured')).status, 404);
  assert.equal((await app.call('/api/platform/agencies')).status, 401);

  identity = 'user_AgencyStaff';
  assert.equal((await app.call('/api/platform/agencies')).status, 403);

  identity = OWNER;
  const listed = await app.call('/api/platform/agencies?status=all');
  assert.equal(listed.status, 200, listed.text);
  assert.equal(listed.json.total, 5);
  assert.equal((await app.call('/api/platform/agencies?unknown=true')).status, 400);

  const humanServices = listed.json.records.find((record) => record.legalName === 'Pennsylvania Department of Human Services');
  const servicePath = `/api/platform/agencies/${humanServices.agencyId}/service`;
  const unavailable = await app.call(servicePath, {
    method: 'PUT',
    body: { serviceKey: 'pa-dhs', serviceName: 'DHS information service', status: 'unavailable' },
  });
  assert.equal(unavailable.status, 200, unavailable.text);
  assert.equal((await app.call('/agency-services/pa-dhs')).status, 404);
  assert.equal((await app.call('/')).status, 200);
  const configured = await app.call(servicePath, {
    method: 'PUT',
    body: { serviceKey: 'pa-dhs', serviceName: 'DHS information service', status: 'configured' },
  });
  assert.equal(configured.status, 200, configured.text);
  assert.equal((await app.call('/agency-services/pa-dhs')).status, 200);
});
