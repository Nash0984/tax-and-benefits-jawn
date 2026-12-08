import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer } from './helpers/startTestServer.js';

const OWNER = 'user_AgencyRegistryOwner';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function catalogScope(catalog) {
  const programCode = catalog.programs.find((value) => value.toLocaleLowerCase('en-US') === 'snap');
  const jurisdictionCode = catalog.jurisdictions.find((value) => value.toLocaleLowerCase('en-US') === 'us');
  assert.ok(programCode, 'the installed rules release must contain SNAP');
  assert.ok(jurisdictionCode, 'the installed rules release must contain U.S. jurisdiction rules');
  return { programCode, jurisdictionCode };
}

function relationship(catalog, authorityRole = 'administrator', overrides = {}) {
  const { programCode, jurisdictionCode } = catalogScope(catalog);
  return {
    authorityRole,
    programCode,
    jurisdictionCode,
    sourceUrl: 'https://example.invalid/program-authority',
    citation: 'Fixture source citation',
    quote: 'The fixture agency administers the program in this jurisdiction.',
    sourceCheckedOn: '2026-12-08',
    ...overrides,
  };
}

function agencyInput(catalog, overrides = {}) {
  return {
    legalName: 'Fixture Benefits Department',
    displayName: 'Fixture Benefits',
    identitySourceUrl: 'https://example.invalid/agency-identity',
    identityCitation: 'Fixture agency identity citation',
    identityQuote: 'Fixture Benefits Department.',
    identityCheckedOn: '2026-12-08',
    relationships: [relationship(catalog)],
    ...overrides,
  };
}

test('agency registry stores issuer and administrator roles with source lineage', () => {
  const db = openPlatformDatabase(':memory:');
  try {
    const platform = createPlatformOwner({ db });
    const setup = platform.issueSetup();
    platform.claim({ code: setup.code }, OWNER);
    const catalog = platform.agencyRegistryOptions(OWNER);
    const { programCode, jurisdictionCode } = catalogScope(catalog);
    const input = agencyInput(catalog, {
      relationships: [
        relationship(catalog, 'administrator'),
        relationship(catalog, 'issuer', {
          sourceUrl: 'https://example.invalid/issuer-authority',
          citation: 'Fixture issuer citation',
          quote: 'The fixture agency issues the program authority.',
        }),
      ],
    });

    const agency = platform.createAgencyRegistryRecord(input, OWNER);
    assert.equal(agency.status, 'recorded');
    assert.equal(agency.relationships.length, 2);
    assert.deepEqual(agency.relationships.map((item) => item.authorityRole).sort(), ['administrator', 'issuer']);
    assert.ok(agency.relationships.every((item) => item.programCode === programCode
      && item.jurisdictionCode === jurisdictionCode));
    const administrator = agency.relationships.find((item) => item.authorityRole === 'administrator');
    const issuer = agency.relationships.find((item) => item.authorityRole === 'issuer');
    assert.equal(administrator.sourceQuoteSha256, sha256(input.relationships[0].quote));
    assert.equal(issuer.sourceQuoteSha256, sha256(input.relationships[1].quote));
    assert.equal(agency.identityEvidence.quoteSha256, sha256(input.identityQuote));
    assert.equal(platform.listAgencyRegistry(OWNER).total, 1);
    assert.equal(verifyAuditLog(db).ok, true);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name LIKE '%case%'").get().count, 0);
  } finally {
    db.close();
  }
});

test('agency registry validates authority evidence without blocking overlapping roles or historical sources', () => {
  const db = openPlatformDatabase(':memory:');
  try {
    const platform = createPlatformOwner({ db });
    const setup = platform.issueSetup();
    platform.claim({ code: setup.code }, OWNER);
    const catalog = platform.agencyRegistryOptions(OWNER);
    const duplicate = relationship(catalog);

    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog, {
      relationships: [duplicate, { ...duplicate, authorityRole: 'ADMINISTRATOR' }],
    }), OWNER), { code: 'duplicate_agency_scope' });
    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog, {
      relationships: [relationship(catalog, 'decision-maker')],
    }), OWNER), { code: 'invalid_agency_authority_role' });
    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog, {
      relationships: [relationship(catalog, 'issuer', { sourceUrl: 'http://example.invalid/source' })],
    }), OWNER), { code: 'invalid_agency_source' });
    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog, {
      relationships: [relationship(catalog, 'issuer', { effectiveTo: '2026-01-01' })],
    }), OWNER), { code: 'invalid_agency_effective_dates' });

    const administrator = platform.createAgencyRegistryRecord(agencyInput(catalog), OWNER);
    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog), OWNER), {
      code: 'agency_registry_record_exists',
    });
    const issuer = platform.createAgencyRegistryRecord(agencyInput(catalog, {
      legalName: 'Fixture Federal Rule Issuer',
      displayName: 'Fixture Issuer',
      identitySourceUrl: 'https://example.invalid/issuer-identity',
      identityCitation: 'Issuer identity fixture citation',
      identityQuote: 'Fixture Federal Rule Issuer.',
      relationships: [relationship(catalog, 'issuer', {
        sourceUrl: 'https://example.invalid/issuer-authority',
      })],
    }), OWNER);
    const otherAdministrator = platform.createAgencyRegistryRecord(agencyInput(catalog, {
      legalName: 'Fixture Local Benefits Office',
      displayName: 'Fixture Local Office',
      identitySourceUrl: 'https://example.invalid/local-identity',
      identityCitation: 'Local office fixture citation',
      identityQuote: 'Fixture Local Benefits Office.',
    }), OWNER);
    const historical = platform.createAgencyRegistryRecord(agencyInput(catalog, {
      legalName: 'Fixture Historical Benefits Office',
      displayName: 'Fixture Historical Office',
      identitySourceUrl: 'https://example.invalid/historical-identity',
      identityCitation: 'Historical office fixture citation',
      identityQuote: 'Fixture Historical Benefits Office.',
      relationships: [relationship(catalog, 'administrator', {
        effectiveFrom: '2020-01-01',
        effectiveTo: '2025-12-31',
        sourceCheckedOn: '2026-12-08',
      })],
    }), OWNER);
    assert.equal(administrator.relationships[0].authorityRole, 'administrator');
    assert.equal(issuer.relationships[0].authorityRole, 'issuer');
    assert.equal(otherAdministrator.relationships[0].jurisdictionCode, administrator.relationships[0].jurisdictionCode);
    assert.equal(historical.relationships[0].effectiveTo, '2025-12-31');
    assert.equal(platform.listAgencyRegistry(OWNER).total, 4);
  } finally {
    db.close();
  }
});

test('agency registry updates append authority relationships and retires without deleting history', () => {
  const db = openPlatformDatabase(':memory:');
  try {
    const platform = createPlatformOwner({ db });
    const setup = platform.issueSetup();
    platform.claim({ code: setup.code }, OWNER);
    const catalog = platform.agencyRegistryOptions(OWNER);
    const agency = platform.createAgencyRegistryRecord(agencyInput(catalog), OWNER);
    const issuer = relationship(catalog, 'issuer');

    const updated = platform.addAgencyAuthorityRelationship(agency.agencyId, issuer, OWNER);
    assert.equal(updated.relationships.length, 2);
    assert.throws(() => platform.addAgencyAuthorityRelationship(agency.agencyId, issuer, OWNER), {
      code: 'agency_relationship_exists',
    });
    const retired = platform.retireAgencyRegistryRecord(agency.agencyId, OWNER);
    assert.equal(retired.status, 'retired');
    assert.ok(retired.relationships.every((item) => item.status === 'retired'));
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM platform_agency_registry').get().count, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM platform_agency_authority_relationships').get().count, 2);
    assert.equal(verifyAuditLog(db).ok, true);
  } finally {
    db.close();
  }
});

test('agency registry routes enforce owner access and report workspace status without inventing workspaces', async (t) => {
  const db = openPlatformDatabase(':memory:');
  const platform = createPlatformOwner({ db });
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
  });
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  t.after(async () => { await app.close(); db.close(); });

  assert.equal((await app.call('/api/platform/agencies')).status, 401);
  identity = 'user_AgencyStaff';
  assert.equal((await app.call('/api/platform/agencies')).status, 403);
  identity = OWNER;
  const setup = platform.issueSetup();
  platform.claim({ code: setup.code }, OWNER);

  const catalogResponse = await app.call('/api/platform/agency-registry/catalog');
  assert.equal(catalogResponse.status, 200, catalogResponse.text);
  const catalog = catalogResponse.json;
  const created = await app.call('/api/platform/agencies', {
    method: 'POST',
    body: agencyInput(catalog),
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.json.status, 'recorded');

  const listed = await app.call('/api/platform/agencies?status=all');
  assert.equal(listed.status, 200, listed.text);
  assert.equal(listed.json.total, 1);
  assert.equal(listed.json.records[0].workspaceConfigured, false);
  assert.equal((await app.call('/api/platform/agencies?unknown=true')).status, 400);
});
