import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getProgramCatalog } from '../src/programs/programCatalog.js';
import { listProgramDirectory } from '../src/programs/programDirectory.js';
import { RULE_SOURCE_CATALOG } from '../src/platform/ruleSourceCatalog.js';
import { createSyntheticSubmissionSimulator, SYNTHETIC_ROUTE_FIXTURE_ID } from '../src/programs/syntheticSubmissionSimulator.js';
import { startTestServer } from './helpers/startTestServer.js';

test('unified catalog preserves every local listing under exactly one public family', () => {
  const catalog = getProgramCatalog();
  assert.equal(catalog.programs.length, 27);
  assert.deepEqual(catalog.programs, listProgramDirectory());
  assert.equal(new Set(catalog.families.map((f) => f.id)).size, catalog.families.length);
  for (const p of catalog.programs) {
    const family = catalog.families.find((f) => f.id === p.familyId);
    assert(family);
    assert.equal(p.familyName, family.name);
    assert(family.instanceIds.includes(p.id));
  }
  for (const family of catalog.families) {
    const instances = catalog.programs.filter((p) => p.familyId === family.id);
    assert.equal(family.instanceCount, instances.length);
    assert.deepEqual(family.instanceIds, instances.map((p) => p.id));
    assert.equal(family.status, instances.length ? 'listings-available' : 'jurisdiction-configuration-needed');
    assert.equal(Object.hasOwn(family, 'actionUrl'), false, 'Families are not authority filing endpoints');
  }
  for (const program of new Set(RULE_SOURCE_CATALOG.flatMap((s) => s.programs))) {
    if (program !== 'MULTI') assert(catalog.families.some((f) => f.id === program), `Missing inventoried family ${program}`);
  }
  assert.equal(catalog.coverage.authorityListingCount, 27);
  assert.equal(catalog.coverage.nationalExecutableCoverageVerified, false);
  catalog.programs.find((p) => p.id === 'phl-wrap-candidate').sourceCodes.push('MUTATION');
  assert(!getProgramCatalog().programs.some((p) => p.sourceCodes.includes('MUTATION')));
});

test('family discovery cannot simulate an official or local submission', () => {
  const catalog = getProgramCatalog();
  const simulator = createSyntheticSubmissionSimulator();
  assert.throws(() => simulator.run({ programId: 'CCDF', fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID }, catalog.programs), { code: 'program_not_found' });
  assert.throws(() => simulator.run({ programId: 'phl-wrap-candidate', fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID }, catalog.programs), { code: 'program_source_unverified' });
  const result = simulator.run({ programId: 'phl-homestead', fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID }, catalog.programs);
  assert.equal(result.applicationDataSent, false);
  assert.equal(result.fullApplicationComplete, false);
});

test('public directory API exposes unified catalog but not private portfolio metadata', async () => {
  const app = await startTestServer({ signedIn: false });
  try {
    const response = await fetch(`${app.baseUrl}/api/programs`);
    assert.equal(response.status, 200);
    const catalog = await response.json();
    assert.deepEqual(catalog, getProgramCatalog());
    for (const family of catalog.families) {
      assert.deepEqual(Object.keys(family).sort(), ['id', 'name', 'category', 'summary', 'instanceIds',
        'instanceCount', 'jurisdictions', 'status', 'coverageNote'].sort());
    }
    assert(!JSON.stringify(catalog).includes('drive.google.com'));
    assert(!JSON.stringify(catalog).includes('github.com'));
  } finally { await app.close(); }
});

test('neutral entry serves only public catalog data without weakening agency boundaries', async () => {
  const app = await startTestServer({ signedIn: false, multiAgency: true, neutralEntry: true });
  try {
    const catalog = await app.call('/api/programs', { anonymous: true });
    assert.equal(catalog.status, 200);
    assert.equal(catalog.json.families.length, 22);
    for (const path of ['/programs', '/programs/', '/programs/index.html']) {
      assert.equal((await app.call(path, { anonymous: true })).status, 200, path);
    }
    const routeCheck = await app.call('/api/programs/simulate', { method: 'POST', anonymous: true,
      body: { programId: 'phl-homestead', fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID } });
    assert.equal(routeCheck.status, 200);
    assert.equal(routeCheck.json.applicationDataSent, false);
    for (const path of ['/api/cases', '/api/documents/1', '/api/partner/records', '/api/programs/private']) {
      assert.equal((await app.call(path, { anonymous: true })).json.error, 'agency_scope_required', path);
    }
    assert.equal((await app.call('/apply.html', { anonymous: true })).status, 303);
    const privatePayload = await app.call('/api/programs/simulate', { method: 'POST', anonymous: true,
      body: { programId: 'phl-homestead', fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID, householdIncome: 200 } });
    assert.equal(privatePayload.status, 400);
  } finally { await app.close(); }
});
