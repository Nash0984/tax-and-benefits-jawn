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

function programAdministration(catalog, overrides = {}) {
  const { programCode, jurisdictionCode } = catalogScope(catalog);
  return {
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
    programAdministrations: [programAdministration(catalog)],
    ...overrides,
  };
}

test('agency registry stores program-administrator scopes with source lineage', () => {
  const db = openPlatformDatabase(':memory:');
  try {
    const platform = createPlatformOwner({ db });
    const setup = platform.issueSetup();
    platform.claim({ code: setup.code }, OWNER);
    const catalog = platform.agencyRegistryOptions(OWNER);
    const first = programAdministration(catalog);
    const secondProgram = catalog.programs.find((value) => value.toLocaleLowerCase('en-US') !== first.programCode.toLocaleLowerCase('en-US'));
    const secondJurisdiction = catalog.jurisdictions.find((value) => value.toLocaleLowerCase('en-US') !== first.jurisdictionCode.toLocaleLowerCase('en-US'));
    assert.ok(secondProgram);
    assert.ok(secondJurisdiction);
    const input = agencyInput(catalog, {
      programAdministrations: [
        first,
        programAdministration(catalog, {
          programCode: secondProgram,
          jurisdictionCode: secondJurisdiction,
          sourceUrl: 'https://example.invalid/second-administration',
          citation: 'Second program-administration fixture citation',
          quote: 'The fixture agency administers another program in this jurisdiction.',
        }),
      ],
    });

    const agency = platform.createAgencyRegistryRecord(input, OWNER);
    assert.equal(agency.status, 'recorded');
    assert.equal(agency.programAdministrations.length, 2);
    assert.ok(agency.programAdministrations.every((item) => item.agencyRole === 'program_administrator'));
    for (const submitted of input.programAdministrations) {
      const stored = agency.programAdministrations.find((item) => item.sourceQuote === submitted.quote);
      assert.equal(stored.sourceQuoteSha256, sha256(submitted.quote));
    }
    assert.equal(agency.identityEvidence.quoteSha256, sha256(input.identityQuote));
    assert.equal(platform.listAgencyRegistry(OWNER).total, 1);
    assert.equal(verifyAuditLog(db).ok, true);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name LIKE '%case%'").get().count, 0);
  } finally {
    db.close();
  }
});

test('agency registry validates program-administrator evidence without treating rule issuers as roles', () => {
  const db = openPlatformDatabase(':memory:');
  try {
    const platform = createPlatformOwner({ db });
    const setup = platform.issueSetup();
    platform.claim({ code: setup.code }, OWNER);
    const catalog = platform.agencyRegistryOptions(OWNER);
    const scope = programAdministration(catalog);

    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog, {
      programAdministrations: [scope, { ...scope, sourceUrl: 'https://example.invalid/duplicate-scope' }],
    }), OWNER), { code: 'duplicate_agency_scope' });
    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog, {
      programAdministrations: [{ ...scope, agencyRole: 'rule_issuer' }],
    }), OWNER), { code: 'invalid_agency_registry_input' });
    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog, {
      programAdministrations: [programAdministration(catalog, { sourceUrl: 'http://example.invalid/source' })],
    }), OWNER), { code: 'invalid_agency_source' });
    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog, {
      programAdministrations: [programAdministration(catalog, { effectiveTo: '2026-01-01' })],
    }), OWNER), { code: 'invalid_agency_effective_dates' });

    const administrator = platform.createAgencyRegistryRecord(agencyInput(catalog), OWNER);
    assert.throws(() => platform.createAgencyRegistryRecord(agencyInput(catalog), OWNER), {
      code: 'agency_registry_record_exists',
    });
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
      programAdministrations: [programAdministration(catalog, {
        effectiveFrom: '2020-01-01',
        effectiveTo: '2025-12-31',
        sourceCheckedOn: '2026-12-08',
      })],
    }), OWNER);
    assert.equal(administrator.programAdministrations[0].agencyRole, 'program_administrator');
    assert.equal(otherAdministrator.programAdministrations[0].jurisdictionCode, administrator.programAdministrations[0].jurisdictionCode);
    assert.equal(historical.programAdministrations[0].effectiveTo, '2025-12-31');
    assert.equal(platform.listAgencyRegistry(OWNER).total, 3);
  } finally {
    db.close();
  }
});

test('agency registry appends program-administration scopes and retires without deleting history', () => {
  const db = openPlatformDatabase(':memory:');
  try {
    const platform = createPlatformOwner({ db });
    const setup = platform.issueSetup();
    platform.claim({ code: setup.code }, OWNER);
    const catalog = platform.agencyRegistryOptions(OWNER);
    const agency = platform.createAgencyRegistryRecord(agencyInput(catalog), OWNER);
    const firstScope = catalogScope(catalog);
    const secondProgram = catalog.programs.find((value) => value.toLocaleLowerCase('en-US') !== firstScope.programCode.toLocaleLowerCase('en-US'));
    assert.ok(secondProgram);
    const nextScope = programAdministration(catalog, {
      programCode: secondProgram,
      sourceUrl: 'https://example.invalid/second-program',
      citation: 'Second program fixture citation',
      quote: 'The fixture agency administers the second program.',
    });

    const updated = platform.addAgencyProgramAdministration(agency.agencyId, nextScope, OWNER);
    assert.equal(updated.programAdministrations.length, 2);
    assert.throws(() => platform.addAgencyProgramAdministration(agency.agencyId, nextScope, OWNER), {
      code: 'agency_program_administration_exists',
    });
    const retired = platform.retireAgencyRegistryRecord(agency.agencyId, OWNER);
    assert.equal(retired.status, 'retired');
    assert.ok(retired.programAdministrations.every((item) => item.status === 'retired'));
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM platform_agency_registry').get().count, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM platform_agency_program_administrations').get().count, 2);
    assert.equal(verifyAuditLog(db).ok, true);
  } finally {
    db.close();
  }
});

test('agency registry routes enforce owner access and do not invent agency services', async (t) => {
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
  assert.equal(listed.json.records[0].agencyServiceConfigured, false);
  assert.equal((await app.call('/api/platform/agencies?unknown=true')).status, 400);
});
