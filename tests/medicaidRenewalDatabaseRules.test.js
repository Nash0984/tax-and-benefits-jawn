import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';
import { createPostgresMedicaidRenewalRuleStore } from '../src/database/postgresMedicaidRenewalRuleStore.js';

const EFFECTIVE_ON = '2026-12-16';

function caseFacts(pkg) {
  return Object.fromEntries(pkg.requiredFacts.map((fact) => {
    if (fact.type === 'Bool') return [fact.name, true];
    if (fact.type === 'Int') return [fact.name, Math.max(fact.minimum ?? 1, 1000)];
    return [fact.name, fact.defaultValue ?? 'verified'];
  }));
}

function provenance(names, { statusFact = null, status = 'verified', omitted = null } = {}) {
  return names.filter((name) => name !== omitted).map((factName) => ({
    factName,
    value: true,
    sourceName: 'Current agency-authorized Medicaid record',
    sourceScope: 'agency_authorized_source',
    observedOn: '2026-12-15',
    verificationStatus: factName === statusFact ? status : 'verified',
    reliable: factName !== statusFact || status !== 'conflicting',
  }));
}

test('database renewal rules cover PA and NY evidence and keep NYC inherited rules in staff review', async (t) => {
  const platform = await createPostgresPlatformFixture();
  const medicaidRenewalRuleStore = createPostgresMedicaidRenewalRuleStore(platform.pool);
  const server = await startTestServer({ medicaidRenewalRuleStore });
  t.after(async () => {
    await server.close();
    await platform.close();
  });

  const { call, signIn } = server;
  const cookie = (await signIn('tester', TEST_PASSWORD)).cookie;
  const catalog = await call('/api/program-cases/catalog', { as: cookie });
  assert.equal(catalog.status, 200, JSON.stringify(catalog.json));
  const getPackage = (jurisdiction) => catalog.json.packages.find((pkg) =>
    pkg.current && pkg.jurisdictionCode === jurisdiction
    && /medicaid$/i.test(pkg.programCode));
  const paPackage = getPackage('pa');
  const nyPackage = getPackage('ny');
  const nycPackage = getPackage('nyc');
  assert.ok(paPackage);
  assert.ok(nyPackage);
  assert.ok(nycPackage);

  async function createCase(pkg, as = cookie) {
    const created = await call('/api/program-cases', {
      method: 'POST',
      as,
      body: { packageId: pkg.id, policyDate: EFFECTIVE_ON },
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const saved = await call(`/api/program-cases/${created.json.id}/facts`, {
      method: 'PUT',
      as,
      body: { version: created.json.version, facts: caseFacts(pkg) },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    return saved.json;
  }

  async function getGroups(pkg) {
    const caseRow = await createCase(pkg);
    const result = await call(
      `/api/program-cases/${caseRow.id}/ex-parte-renewal-groups?on=${EFFECTIVE_ON}`,
      { as: cookie },
    );
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return { caseRow, groups: result.json.groups };
  }

  const pa = await getGroups(paPackage);
  const paDisability = pa.groups.find((group) => group.id === 'pa_mno_tj');
  const paNursing = pa.groups.find((group) => group.id === 'nursing_facility');
  const paHcbs = pa.groups.find((group) => group.id === 'hcbs_community');
  assert.ok(paDisability, JSON.stringify(pa.groups));
  assert.ok(paNursing, JSON.stringify(pa.groups));
  assert.ok(paHcbs, JSON.stringify(pa.groups));
  assert.equal(paDisability.scopeCoverage, 'exact_jurisdiction');
  assert.equal(paNursing.scopeCoverage, 'exact_jurisdiction');
  assert.equal(paHcbs.scopeCoverage, 'exact_jurisdiction');

  const ny = await getGroups(nyPackage);
  const nyDisability = ny.groups.find((group) => group.id === 'ny_disabled_non_ssi');
  const nyNursing = ny.groups.find((group) => group.id === 'nursing_facility');
  const nyPersonalCare = ny.groups.find((group) => group.id === 'personal_care');
  assert.equal(nyDisability.scopeCoverage, 'exact_jurisdiction');
  assert.equal(nyNursing.scopeCoverage, 'exact_jurisdiction');
  assert.equal(nyPersonalCare.scopeCoverage, 'exact_jurisdiction');

  const nyc = await getGroups(nycPackage);
  assert.equal(nyc.groups.find((group) => group.id === 'nursing_facility').scopeCoverage, 'inherited');
  assert.equal(nyc.groups.find((group) => group.id === 'personal_care').scopeCoverage, 'inherited');

  async function review(pkg, group, facts, caseRow = null, unsupportedCriteria = []) {
    const target = caseRow ?? await createCase(pkg);
    const result = await call(`/api/program-cases/${target.id}/ex-parte-renewals`, {
      method: 'POST',
      as: cookie,
      body: {
        effectiveOn: EFFECTIVE_ON,
        pathway: 'non_magi',
        coverageGroup: group.id,
        factProvenance: facts,
        unsupportedCriteria,
        otherBasesConsidered: true,
        summary: 'Current disability or care-level evidence reviewed.',
      },
    });
    assert.equal(result.status, 201, JSON.stringify(result.json));
    return result.json.exParte;
  }

  const disabilityFact = 'pa_mno_tj_disability_basis_current';
  const disabilityNames = paDisability.facts.map((fact) => fact.name);
  const disabilitySatisfied = await review(
    paPackage, paDisability, provenance(disabilityNames), pa.caseRow,
  );
  assert.equal(disabilitySatisfied.reviewOutcome, 'review_ready');
  assert.ok(disabilitySatisfied.ruleCheck.legalBasis.some((item) => item.citation === '55 Pa. Code § 141.81(c)(3)(iv)(A)'));

  const disabilityMissing = await review(
    paPackage, paDisability, provenance(disabilityNames, { omitted: disabilityFact }),
  );
  assert.equal(disabilityMissing.routingReason, 'missing_facts');
  assert.equal(disabilityMissing.reviewOutcome, 'staff_review_required');

  const disabilityConflicting = await review(
    paPackage, paDisability, provenance(disabilityNames, { statusFact: disabilityFact, status: 'conflicting' }),
  );
  assert.equal(disabilityConflicting.routingReason, 'conflicting_facts');
  assert.equal(disabilityConflicting.adverseActionBlocked, true);

  const disabilityStale = await review(
    paPackage, paDisability, provenance(disabilityNames, { statusFact: disabilityFact, status: 'stale' }),
  );
  assert.equal(disabilityStale.routingReason, 'stale_facts');

  const nursingNames = paNursing.facts.map((fact) => fact.name);
  const nursingSatisfied = await review(
    paPackage, paNursing, provenance(nursingNames),
  );
  assert.equal(nursingSatisfied.reviewOutcome, 'review_ready');
  assert.ok(nursingSatisfied.ruleCheck.legalBasis.some((item) => item.citation.startsWith('55 Pa. Code § 1181.54')));

  const nursingMissing = await review(
    paPackage, paNursing, provenance(nursingNames, { omitted: nursingNames[0] }),
  );
  assert.equal(nursingMissing.routingReason, 'missing_facts');
  assert.equal(nursingMissing.reviewOutcome, 'staff_review_required');

  const nursingConflicting = await review(
    paPackage, paNursing, provenance(nursingNames, { statusFact: nursingNames[1], status: 'conflicting' }),
  );
  assert.equal(nursingConflicting.routingReason, 'conflicting_facts');

  const nursingStale = await review(
    paPackage, paNursing, provenance(nursingNames, { statusFact: nursingNames[0], status: 'stale' }),
  );
  assert.equal(nursingStale.routingReason, 'stale_facts');

  const paHcbsReview = await review(paPackage, paHcbs, provenance(paHcbs.facts.map((fact) => fact.name)));
  assert.equal(paHcbsReview.reviewOutcome, 'review_ready');

  const nyDisabilityReview = await review(
    nyPackage, nyDisability, provenance(nyDisability.facts.map((fact) => fact.name)), ny.caseRow,
  );
  assert.equal(nyDisabilityReview.reviewOutcome, 'review_ready');

  const nyNursingReview = await review(
    nyPackage, nyNursing, provenance(nyNursing.facts.map((fact) => fact.name)),
  );
  assert.equal(nyNursingReview.reviewOutcome, 'review_ready');

  const nyPersonalCareReview = await review(
    nyPackage, nyPersonalCare, provenance(nyPersonalCare.facts.map((fact) => fact.name)),
  );
  assert.equal(nyPersonalCareReview.reviewOutcome, 'review_ready');

  const inheritedNycReview = await review(
    nycPackage,
    nyc.groups.find((group) => group.id === 'personal_care'),
    provenance(nyc.groups.find((group) => group.id === 'personal_care').facts.map((fact) => fact.name)),
    nyc.caseRow,
  );
  assert.equal(inheritedNycReview.scopeCoverage, 'inherited');
  assert.equal(inheritedNycReview.reviewOutcome, 'staff_review_required');
  assert.equal(inheritedNycReview.routingReason, 'unsupported_pathway_criteria');

  const unsupportedNycReview = await review(
    nycPackage,
    { id: 'pa_mno_tj' },
    [],
    nyc.caseRow,
  );
  assert.equal(unsupportedNycReview.reviewOutcome, 'staff_review_required');
  assert.equal(unsupportedNycReview.routingReason, 'unsupported_pathway_criteria');
});

test('changing a PostgreSQL renewal record changes the loaded rule release', async (t) => {
  const platform = await createPostgresPlatformFixture();
  t.after(() => platform.close());
  const store = createPostgresMedicaidRenewalRuleStore(platform.pool);
  const before = await store.loadRelease();
  const selected = await platform.pool.query(`SELECT record_json FROM platform_medicaid_renewal_rule_records
    WHERE rule_id = $1 AND jurisdiction_code = $2`,
  ['medicaid.renewal.pa-ltss-hcbs-nfce', 'PA']);
  const record = JSON.parse(selected.rows[0].record_json);
  record.versions[0].notes += ' Database changes are loaded on the next request.';
  const recordJson = JSON.stringify(record);
  const contentSha256 = createHash('sha256').update(recordJson).digest('hex');
  await platform.pool.query(`UPDATE platform_medicaid_renewal_rule_records
    SET record_json = $1, content_sha256 = $2
    WHERE rule_id = $3 AND jurisdiction_code = $4`,
  [recordJson, contentSha256, record.id, record.jurisdiction]);
  const after = await store.loadRelease();
  assert.notEqual(after.identity.revision, before.identity.revision);
  assert.match(after.inspect(record.id, {
    program: 'medicaid',
    jurisdiction: 'PA',
    on: EFFECTIVE_ON,
  }).candidates[0].version.notes, /Database changes are loaded/);
});
