import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import {
  evaluateMedicaidExParteRenewal,
  listMedicaidNonMagiRenewalGroups,
  validateExParteReviewInput,
} from '../src/programs/medicaidExParteRenewal.js';
import { createSharedRuleRelease, installedSharedRules } from '../src/rules/shared/release.js';
import { evaluateSharedRules } from '../src/rules/shared/index.js';

import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';
import { createPostgresMedicaidRenewalRuleStore } from '../src/database/postgresMedicaidRenewalRuleStore.js';

function createClock(startIso = '2026-12-08T10:00:00.000Z') {
  let current = Date.parse(startIso);
  return {
    now: () => new Date(current),
    advanceHours(hours) {
      current += Math.round(hours * 3600000);
    },
  };
}

test('Medicaid renewal records load from PostgreSQL with verified primary quote hashes', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(() => fixture.close());
  const release = await createPostgresMedicaidRenewalRuleStore(fixture.pool).loadRelease();
  const records = release.list({ program: 'medicaid', limit: 100 }).records;
  assert.equal(records.length, 17);
  assert.ok(records.every((record) => record.source.repository === 'platform-postgresql'));
  for (const id of [
    'medicaid.renewal.pa-mno-tj-disability',
    'medicaid.renewal.nursing-facility-level-of-care',
    'medicaid.renewal.pa-ltss-hcbs-nfce',
    'medicaid.renewal.ny-disability-non-ssi',
    'medicaid.renewal.ny-personal-care-level-of-care',
  ]) {
    const jurisdiction = id.startsWith('medicaid.renewal.pa-') ? 'PA' : 'NY';
    const candidate = release.inspect(id, {
      program: 'medicaid',
      jurisdiction,
      on: '2026-12-16',
    }).candidates.find((item) => item.distance === 0);
    assert.ok(candidate, `Expected exact database rule ${id}`);
    assert.equal(candidate.sourceEvidence.status, 'valid');
    assert.equal(candidate.version.evidence.tier, 0);
    for (const basis of candidate.version.legal_basis) {
      assert.equal(createHash('sha256').update(basis.quote).digest('hex'), basis.quote_sha256);
    }
  }
});

test('New York and NYC medically needy records carry local scope, effective dates, and verified quote hashes', () => {
  const paths = [
    '../rules/shared/rules/NY/medicaid/medicaid-renewal-medically-needy-income-period-standard-ny.json',
    '../rules/shared/rules/NY/medicaid/medicaid-renewal-medically-needy-resource-limit-ny.json',
    '../rules/shared/rules/NY/medicaid/medicaid-renewal-medically-needy-ssi-related-ny.json',
    '../rules/shared/rules/NY/medicaid/medicaid-renewal-medically-needy-under-21-adc-related-ny.json',
    '../rules/shared/rules/NYC/medicaid/medicaid-renewal-medically-needy-income-period-standard-nyc.json',
    '../rules/shared/rules/NYC/medicaid/medicaid-renewal-medically-needy-resource-limit-nyc.json',
    '../rules/shared/rules/NYC/medicaid/medicaid-renewal-medically-needy-ssi-related-nyc.json',
    '../rules/shared/rules/NYC/medicaid/medicaid-renewal-medically-needy-under-21-adc-related-nyc.json',
  ];
  for (const path of paths) {
    const record = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
    assert.equal(record.jurisdiction, path.includes('/NYC/') ? 'NYC' : 'NY');
    assert.equal(record.program, 'medicaid');
    assert.equal(record.versions.length, 2);
    assert.equal(record.versions[0].effective.from, '2025-01-01');
    assert.equal(record.versions[0].effective.to, '2025-12-31');
    assert.equal(record.versions[1].effective.from, '2026-01-01');
    for (const version of record.versions) {
      assert.equal(version.status, 'active');
      assert.equal(version.evidence.tier, 0);
      assert.ok(version.legal_basis.some((basis) => basis.quote));
      for (const basis of version.legal_basis) {
        assert.equal(createHash('sha256').update(basis.quote).digest('hex'), basis.quote_sha256);
      }
    }
    if (record.renewalApplicability) {
      assert.deepEqual(
        Object.keys(record.renewalApplicability.factLabels).sort(),
        record.inputs.map((input) => input.fact).sort(),
      );
    }
  }
});

function factsForRule(record, values) {
  return Object.fromEntries(record.inputs.map((input) => {
    assert.ok(Object.hasOwn(values, input.fact), `Missing test value for ${input.fact}`);
    return [input.fact, {
      value: values[input.fact],
      unit: input.unit,
      period: input.period ?? 'none',
    }];
  }));
}

async function evaluateRuleAt(release, jurisdiction, on, ruleId, values) {
  const scope = { program: 'medicaid', jurisdiction, on };
  const selected = release.resolve(ruleId, scope);
  return evaluateSharedRules({
    scope,
    targets: [ruleId],
    facts: factsForRule(selected.record, values),
  }, { release });
}

test('New York and NYC medically needy rules resolve exact groups and effective income and resource limits', async () => {
  const release = installedSharedRules();
  const localGroupIds = [
    'medically_needy_ssi_related',
    'medically_needy_under_21_adc_related',
  ];

  for (const jurisdiction of ['NY', 'NYC']) {
    const beforeLocalRules = listMedicaidNonMagiRenewalGroups({
      release, jurisdiction, on: '2024-12-31',
    });
    assert.ok(localGroupIds.every((id) =>
      !beforeLocalRules.groups.some((group) => group.id === id && group.scopeCoverage === 'exact_jurisdiction')));

    for (const on of ['2025-12-31', '2026-01-01']) {
      const groups = listMedicaidNonMagiRenewalGroups({ release, jurisdiction, on });
      for (const id of localGroupIds) {
        const group = groups.groups.find((item) => item.id === id);
        assert.ok(group, `${jurisdiction} must expose ${id} on ${on}`);
        assert.equal(group.jurisdiction, jurisdiction);
        assert.equal(group.scopeCoverage, 'exact_jurisdiction');
      }
    }

    const income2025 = release.resolve('medicaid.renewal.medically-needy-income-period-standard', {
      program: 'medicaid', jurisdiction, on: '2025-12-31',
    });
    const income2026 = release.resolve('medicaid.renewal.medically-needy-income-period-standard', {
      program: 'medicaid', jurisdiction, on: '2026-01-01',
    });
    const resources2025 = release.resolve('medicaid.renewal.medically-needy-resource-limit', {
      program: 'medicaid', jurisdiction, on: '2025-12-31',
    });
    const resources2026 = release.resolve('medicaid.renewal.medically-needy-resource-limit', {
      program: 'medicaid', jurisdiction, on: '2026-01-01',
    });
    assert.equal(income2025.record.jurisdiction, jurisdiction);
    assert.equal(income2026.record.jurisdiction, jurisdiction);
    assert.equal(resources2025.record.jurisdiction, jurisdiction);
    assert.equal(resources2026.record.jurisdiction, jurisdiction);
    assert.equal(income2025.version.value['11'], 180000);
    assert.equal(income2025.version.value['16'], 1080000);
    assert.equal(income2025.version.value['21'], 243300);
    assert.equal(income2025.version.value['26'], 1459800);
    assert.equal(income2026.version.value['11'], 183600);
    assert.equal(income2026.version.value['16'], 1101600);
    assert.equal(income2026.version.value['21'], 248900);
    assert.equal(income2026.version.value['26'], 1493400);
    assert.equal(resources2025.version.value['1'], 3239600);
    assert.equal(resources2025.version.value['2'], 4378100);
    assert.equal(resources2026.version.value['1'], 3303800);
    assert.equal(resources2026.version.value['2'], 4479600);
  }

  const under21Id = 'medicaid.renewal.non-magi-medically-needy-under-21-adc-related.ny';
  const under21 = {
    medicaid_medically_needy_under_21_adc_related_eligible: true,
    medicaid_medically_needy_household_size: 1,
    medicaid_spenddown_coverage_period: 'outpatient_month',
    medicaid_spenddown_budget_month_count: 1,
    medicaid_income_spenddown_period_uses_one_effective_standard: true,
    medicaid_net_available_income_period_cents: 180000,
    medicaid_income_spenddown_bills_applied_cents: 0,
  };
  const atIncomeLimit = await evaluateRuleAt(release, 'NY', '2025-12-31', under21Id, under21);
  assert.equal(atIncomeLimit.status, 'completed');
  assert.equal(atIncomeLimit.values[under21Id], true);
  const oneCentOver = await evaluateRuleAt(release, 'NY', '2025-12-31', under21Id, {
    ...under21, medicaid_net_available_income_period_cents: 180001,
  });
  assert.equal(oneCentOver.status, 'completed');
  assert.equal(oneCentOver.values[under21Id], false);
  const exactIncomeSpenddown = await evaluateRuleAt(release, 'NY', '2025-12-31', under21Id, {
    ...under21,
    medicaid_net_available_income_period_cents: 180001,
    medicaid_income_spenddown_bills_applied_cents: 1,
  });
  assert.equal(exactIncomeSpenddown.values[under21Id], true);
  const sixMonthLimit = await evaluateRuleAt(release, 'NY', '2025-12-31', under21Id, {
    ...under21,
    medicaid_spenddown_coverage_period: 'acute_inpatient_six_month',
    medicaid_spenddown_budget_month_count: 6,
    medicaid_net_available_income_period_cents: 1080000,
  });
  assert.equal(sixMonthLimit.values[under21Id], true);
  const unsupportedWindow = await evaluateRuleAt(release, 'NY', '2025-12-31', under21Id, {
    ...under21, medicaid_spenddown_coverage_period: 'respite_care',
  });
  assert.equal(unsupportedWindow.values[under21Id], false);
  assert.ok(!release.resolve(under21Id, {
    program: 'medicaid', jurisdiction: 'NY', on: '2025-12-31',
  }).record.inputs.some((input) => /resource/i.test(input.fact)));

  const ssiId = 'medicaid.renewal.non-magi-medically-needy-ssi-related.ny';
  const ssi = {
    medicaid_medically_needy_ssi_related_eligible: true,
    medicaid_medically_needy_household_size: 1,
    medicaid_spenddown_coverage_period: 'outpatient_month',
    medicaid_spenddown_budget_month_count: 1,
    medicaid_income_spenddown_period_uses_one_effective_standard: true,
    medicaid_net_available_income_period_cents: 180000,
    medicaid_income_spenddown_bills_applied_cents: 0,
    medicaid_resource_snapshot_uses_current_standard: true,
    medicaid_net_available_resources_cents: 3239600,
    medicaid_resource_spenddown_bills_applied_cents: 0,
  };
  const atResourceLimit = await evaluateRuleAt(release, 'NY', '2025-12-31', ssiId, ssi);
  assert.equal(atResourceLimit.values[ssiId], true);
  const oneCentOverResourceLimit = await evaluateRuleAt(release, 'NY', '2025-12-31', ssiId, {
    ...ssi, medicaid_net_available_resources_cents: 3239601,
  });
  assert.equal(oneCentOverResourceLimit.values[ssiId], false);
  const exactResourceSpenddown = await evaluateRuleAt(release, 'NY', '2025-12-31', ssiId, {
    ...ssi,
    medicaid_net_available_resources_cents: 3239601,
    medicaid_resource_spenddown_bills_applied_cents: 1,
  });
  assert.equal(exactResourceSpenddown.values[ssiId], true);

  const nycSsiId = 'medicaid.renewal.non-magi-medically-needy-ssi-related.nyc';
  const nyc2026 = await evaluateRuleAt(release, 'NYC', '2026-01-01', nycSsiId, {
    ...ssi,
    medicaid_net_available_income_period_cents: 183600,
    medicaid_net_available_resources_cents: 3303800,
  });
  assert.equal(nyc2026.status, 'completed');
  assert.equal(nyc2026.values[nycSsiId], true);
});

async function setupMedicaidCase(call, pkg, facts, policyDate = '2026-12-08', as = undefined) {
  const created = await call('/api/program-cases', {
    method: 'POST',
    as,
    body: { packageId: pkg.id, policyDate },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const saved = await call(`/api/program-cases/${created.json.id}/facts`, {
    method: 'PUT',
    as,
    body: { version: created.json.version, facts },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  return saved.json;
}

test('Medicaid ex parte renewals handle MAGI, non-MAGI, exceptions, notices, reporting, and boundaries', async (t) => {
  const clock = createClock('2026-12-08T10:00:00.000Z');
  const platformFixture = await createPostgresPlatformFixture({ clock: clock.now });
  const medicaidRenewalRuleStore = createPostgresMedicaidRenewalRuleStore(platformFixture.pool);
  const server = await startTestServer({ clock: clock.now, multiAgency: true, medicaidRenewalRuleStore });
  t.after(async () => {
    await server.close();
    await platformFixture.close();
  });
  const { call, signIn, personSignIn, db, tenants } = server;
  const reviewerCookie = (await signIn('worker', TEST_PASSWORD)).cookie;
  const secondAgencyHost = tenants.find((item) => item.agencyId !== 'synthetic-demo')?.hostnames?.[0];
  assert.ok(secondAgencyHost, 'Expected a second agency host for multi-agency isolation verification');
  const secondAgencyCookie = (await signIn('tester', TEST_PASSWORD, secondAgencyHost)).cookie;

  const catalog = await call('/api/program-cases/catalog');
  assert.equal(catalog.status, 200);
  const medicaidPkg = catalog.json.packages.find((pkg) =>
    pkg.current && pkg.programCode === 'MEDICAID' && pkg.jurisdictionCode === 'us'
    && pkg.rules.some((rule) => rule.id === 'fr_fed_medicaid_ex_parte_dual_condition'));
  assert.ok(medicaidPkg, 'Expected current US MEDICAID package in catalog');
  const snapPkg = catalog.json.packages.find((pkg) =>
    pkg.current && pkg.programCode === 'SNAP');
  assert.ok(snapPkg, 'Expected current SNAP package in catalog');

  // Verify the active portfolio Medicaid package replaced the old two-condition fact names
  const requiredNames = medicaidPkg.requiredFacts.map((fact) => fact.name);
  assert.ok(!requiredNames.includes('exParteRenewalApproved'));
  assert.ok(!requiredNames.includes('householdCompositionUnchanged'));
  assert.ok(requiredNames.includes('reliableAgencyInformationAvailable'));
  assert.ok(requiredNames.includes('requiredFactorsVerifiedSufficient'));

  const baseMedicaidFacts = {};
  for (const fact of medicaidPkg.requiredFacts) {
    if (fact.type === 'Bool') {
      baseMedicaidFacts[fact.name] = !/conflicting|unsupported/i.test(fact.name);
    } else if (fact.type === 'Int') {
      baseMedicaidFacts[fact.name] = Math.max(fact.minimum ?? 1, 1000);
    } else {
      baseMedicaidFacts[fact.name] = fact.defaultValue ?? 'verified';
    }
  }

  // 1. MAGI case with sufficient verified case-scoped provenance -> review_ready, NO automatic decision
  const magiCase = await setupMedicaidCase(call, medicaidPkg, baseMedicaidFacts);
  const installedRelease = await medicaidRenewalRuleStore.loadRelease();
  const renewalGroups = await call(
    `/api/program-cases/${magiCase.id}/ex-parte-renewal-groups?on=2026-12-08`,
  );
  assert.equal(renewalGroups.status, 200, JSON.stringify(renewalGroups.json));
  assert.equal(renewalGroups.json.scope.jurisdiction, 'us');
  assert.deepEqual(renewalGroups.json.groups.map((group) => group.id).sort(), ['medically_needy', 'ssi']);
  assert.ok(renewalGroups.json.groups.every((group) => group.scopeCoverage === 'exact_jurisdiction'));
  for (const jurisdiction of ['PA', 'NY', 'NYC']) {
    const localGroups = listMedicaidNonMagiRenewalGroups({
      release: installedRelease,
      jurisdiction,
      on: '2026-12-16',
    });
    assert.equal(localGroups.scope.jurisdiction, jurisdiction);
    if (jurisdiction === 'PA') {
      assert.deepEqual(localGroups.groups.map((group) => group.id).sort(), [
        'hcbs_community',
        'medically_needy',
        'nursing_facility',
        'pa_mno_tj',
        'ssi',
      ]);
      assert.ok(localGroups.groups.filter((group) =>
        ['pa_mno_tj', 'hcbs_community', 'nursing_facility'].includes(group.id))
        .every((group) => group.scopeCoverage === 'exact_jurisdiction'));
      assert.ok(localGroups.groups.filter((group) => ['medically_needy', 'ssi'].includes(group.id))
        .every((group) => group.scopeCoverage === 'inherited'));
    } else if (jurisdiction === 'NY') {
      assert.deepEqual(localGroups.groups.map((group) => group.id).sort(), [
        'medically_needy',
        'medically_needy_ssi_related',
        'medically_needy_under_21_adc_related',
        'nursing_facility',
        'ny_disabled_non_ssi',
        'personal_care',
        'ssi',
      ]);
      assert.ok(localGroups.groups.filter((group) => group.id.startsWith('medically_needy_')
        || ['nursing_facility', 'ny_disabled_non_ssi', 'personal_care'].includes(group.id))
        .every((group) => group.scopeCoverage === 'exact_jurisdiction'));
      assert.ok(localGroups.groups.filter((group) => ['medically_needy', 'ssi'].includes(group.id))
        .every((group) => group.scopeCoverage === 'inherited'));
    } else {
      assert.deepEqual(localGroups.groups.map((group) => group.id).sort(), [
        'medically_needy',
        'medically_needy_ssi_related',
        'medically_needy_under_21_adc_related',
        'nursing_facility',
        'ny_disabled_non_ssi',
        'personal_care',
        'ssi',
      ]);
      assert.ok(localGroups.groups.filter((group) =>
        ['medically_needy_ssi_related', 'medically_needy_under_21_adc_related'].includes(group.id))
        .every((group) => group.scopeCoverage === 'exact_jurisdiction'));
      assert.ok(!localGroups.groups.some((group) => group.id === 'pa_mno_tj'));
      assert.ok(localGroups.groups.filter((group) =>
        ['nursing_facility', 'ny_disabled_non_ssi', 'personal_care'].includes(group.id))
        .every((group) => group.scopeCoverage === 'inherited'));
      assert.ok(localGroups.groups.filter((group) => ['medically_needy', 'ssi'].includes(group.id))
        .every((group) => group.scopeCoverage === 'inherited'));
    }
  }
  const fullProvenance = medicaidPkg.requiredFacts
    .filter((fact) => fact.role !== 'policy_parameter')
    .map((fact) => ({
      factName: fact.name,
      value: baseMedicaidFacts[fact.name],
      sourceName: 'Case record (verified prior determination)',
      sourceScope: 'case_record',
      observedOn: '2026-12-01',
      verificationStatus: 'verified',
      reliable: true,
    }));
  const nonMagiSsiInput = validateExParteReviewInput({
    effectiveOn: '2026-12-08',
    pathway: 'non_magi',
    coverageGroup: 'ssi',
    factProvenance: ['ssi_recipient', 'medicaid_ssi_eligible'].map((factName) => ({
      factName,
      value: true,
      sourceName: 'Authorized state eligibility record',
      sourceScope: 'agency_authorized_source',
      observedOn: '2026-12-01',
      verificationStatus: 'verified',
      reliable: true,
    })),
    unsupportedCriteria: [],
    otherBasesConsidered: true,
  });
  for (const jurisdiction of ['PA', 'NY', 'NYC']) {
    const scopedNonMagiResult = await evaluateMedicaidExParteRenewal({
      caseRow: { program_code: 'MEDICAID', jurisdiction_code: jurisdiction },
      pkg: medicaidPkg,
      reviewInput: nonMagiSsiInput,
      actor: 'jurisdiction-scope-test',
      reviewedAt: '2026-12-08T10:00:00.000Z',
      release: installedRelease,
    });
    assert.equal(scopedNonMagiResult.ruleCheck.scope.jurisdiction, jurisdiction);
    assert.equal(scopedNonMagiResult.scopeCoverage, 'inherited');
    assert.equal(scopedNonMagiResult.ruleCheck.sufficient, false);
    assert.equal(scopedNonMagiResult.routingReason, 'unsupported_pathway_criteria');
    assert.match(scopedNonMagiResult.missingInformation
      .map((item) => item.item).join(' '), new RegExp(jurisdiction));
  }

  const unencodedNewYorkGroupInput = validateExParteReviewInput({
    effectiveOn: '2026-12-08',
    pathway: 'non_magi',
    coverageGroup: 'medically_needy_pregnant',
    factProvenance: [],
    unsupportedCriteria: [],
    otherBasesConsidered: true,
  });
  const unencodedNewYorkGroup = await evaluateMedicaidExParteRenewal({
    caseRow: { program_code: 'MEDICAID', jurisdiction_code: 'NYC' },
    pkg: medicaidPkg,
    reviewInput: unencodedNewYorkGroupInput,
    actor: 'jurisdiction-scope-test',
    reviewedAt: '2026-12-08T10:00:00.000Z',
    release: installedRelease,
  });
  assert.equal(unencodedNewYorkGroup.reviewOutcome, 'staff_review_required');
  assert.equal(unencodedNewYorkGroup.routingReason, 'unsupported_pathway_criteria');
  assert.equal(unencodedNewYorkGroup.automaticEligibilityDecision, false);
  assert.match(unencodedNewYorkGroup.missingInformation.map((item) => item.item).join(' '), /no encoded renewal rule/i);

  const magiExParte = await call(`/api/program-cases/${magiCase.id}/ex-parte-renewals`, {
    method: 'POST',
    body: {
      effectiveOn: '2026-12-08',
      pathway: 'magi',
      factProvenance: fullProvenance,
      unsupportedCriteria: [],
      otherBasesConsidered: true,
      summary: 'All required MAGI facts verified from current case record.',
    },
  });
  assert.equal(magiExParte.status, 201, JSON.stringify(magiExParte.json));
  assert.equal(magiExParte.json.initiationMode, 'agency_ex_parte');
  assert.equal(magiExParte.json.status, 'in_review');
  assert.equal(magiExParte.json.exParte.pathway, 'magi');
  assert.equal(magiExParte.json.exParte.reviewOutcome, 'review_ready');
  assert.equal(magiExParte.json.exParte.routingReason, 'sufficient_reliable_information');
  assert.equal(magiExParte.json.exParte.nextResponsibleRole, 'authorized_caseworker');
  assert.equal(magiExParte.json.exParte.automaticEligibilityDecision, false);
  assert.equal(magiExParte.json.exParte.ruleCheck.sufficient, true);
  assert.equal(magiExParte.json.exParte.ruleCheck.humanDecision, null);
  assert.ok(magiExParte.json.exParte.ruleCheck.release.revision);
  assert.ok(magiExParte.json.exParte.noticeBasis.correctionInstructions.includes('inaccurate'));

  // Confirm no automatic eligibility decision was created on the case
  const magiDetailBeforeDecision = await call(`/api/program-cases/${magiCase.id}`);
  assert.equal(magiDetailBeforeDecision.json.decision, null);

  // Authorized staff records final eligibility decision separately after running case evaluation
  const caseEval = await call(`/api/program-cases/${magiCase.id}/evaluate`, {
    method: 'POST',
    body: { version: magiDetailBeforeDecision.json.version },
  });
  assert.equal(caseEval.status, 200, JSON.stringify(caseEval.json));
  const decisionRes = await call(`/api/program-cases/${magiCase.id}/decision`, {
    method: 'POST',
    body: {
      version: caseEval.json.version,
      decision: 'approve',
      note: 'Authorized caseworker reviewed verified MAGI ex parte evidence and approved renewal.',
      manualRulesReviewed: true,
    },
  });
  assert.equal(decisionRes.status, 200, JSON.stringify(decisionRes.json));

  clock.advanceHours(2);
  const refreshedAdminCookie = (await signIn('tester', TEST_PASSWORD)).cookie;
  const refreshedReviewerCookie = (await signIn('worker', TEST_PASSWORD)).cookie;
  const evaluatedEvent = await call(
    `/api/program-cases/${magiCase.id}/lifecycle-events/${magiExParte.json.id}/evaluate`,
    {
      method: 'POST',
      as: refreshedAdminCookie,
      body: { version: magiExParte.json.version },
    },
  );
  assert.equal(evaluatedEvent.status, 200, JSON.stringify(evaluatedEvent.json));
  const processedMagi = await call(
    `/api/program-cases/${magiCase.id}/lifecycle-events/${magiExParte.json.id}/status`,
    {
      method: 'POST',
      as: refreshedAdminCookie,
      body: {
        version: evaluatedEvent.json.version,
        status: 'processed',
        note: 'Renewal processed following separate authorized staff approval decision.',
      },
    },
  );
  assert.equal(processedMagi.status, 200, JSON.stringify(processedMagi.json));
  assert.ok(processedMagi.json.noticeDraftSuggestion, 'Expected accessible notice draft suggestion after approval');
  assert.match(processedMagi.json.noticeDraftSuggestion.body, /How to correct inaccurate information/);
  assert.match(processedMagi.json.noticeDraftSuggestion.body, /in-app access only/i);

  // Connect accessible resident-account notice flow with independent reviewer
  const draftNotice = await call(`/api/program-cases/${magiCase.id}/notices`, {
    method: 'POST',
    as: refreshedAdminCookie,
    body: {
      version: decisionRes.json.version,
      kind: processedMagi.json.noticeDraftSuggestion.kind,
      title: processedMagi.json.noticeDraftSuggestion.title,
      body: processedMagi.json.noticeDraftSuggestion.body,
    },
  });
  assert.equal(draftNotice.status, 201, JSON.stringify(draftNotice.json));
  const submittedNotice = await call(`/api/program-cases/${magiCase.id}/notices/${draftNotice.json.id}/submit`, {
    method: 'POST',
    as: refreshedAdminCookie,
    body: { revision: 1 },
  });
  assert.equal(submittedNotice.status, 200);
  const approvedNotice = await call(`/api/program-cases/${magiCase.id}/notices/${draftNotice.json.id}/review`, {
    method: 'POST',
    as: refreshedReviewerCookie,
    body: {
      revision: 1,
      decision: 'approve',
      note: 'Independent staff reviewer verified decision basis, correction instructions, and account-only boundary.',
    },
  });
  assert.equal(approvedNotice.status, 200, JSON.stringify(approvedNotice.json));
  assert.equal(approvedNotice.json.revisions[0].delivery.channel, 'resident_account');
  assert.ok(approvedNotice.json.revisions[0].delivery.availableAt);

  // 2. Non-MAGI case with unsupported pathway criteria -> staff_review_required (never adverse decision)
  const nonMagiCase = await setupMedicaidCase(call, medicaidPkg, baseMedicaidFacts, '2026-12-08', refreshedAdminCookie);
  const nonMagiUnsupported = await call(`/api/program-cases/${nonMagiCase.id}/ex-parte-renewals`, {
    method: 'POST',
    as: refreshedAdminCookie,
    body: {
      effectiveOn: '2026-12-08',
      pathway: 'non_magi',
      coverageGroup: 'other',
      factProvenance: fullProvenance,
      unsupportedCriteria: ['Non-MAGI countable resource limit verification'],
      otherBasesConsidered: false,
      summary: 'Non-MAGI resource criterion is not encoded and stays with staff.',
    },
  });
  assert.equal(nonMagiUnsupported.status, 201, JSON.stringify(nonMagiUnsupported.json));
  assert.equal(nonMagiUnsupported.json.exParte.pathway, 'non_magi');
  assert.equal(nonMagiUnsupported.json.exParte.reviewOutcome, 'staff_review_required');
  assert.equal(nonMagiUnsupported.json.exParte.routingReason, 'unsupported_pathway_criteria');
  assert.equal(nonMagiUnsupported.json.exParte.nextResponsibleRole, 'caseworker');
  assert.equal(nonMagiUnsupported.json.exParte.adverseActionBlocked, true);
  assert.equal(nonMagiUnsupported.json.exParte.ruleCheck.sufficient, false);
  const nonMagiDetail = await call(`/api/program-cases/${nonMagiCase.id}`, { as: refreshedAdminCookie });
  assert.equal(nonMagiDetail.json.decision, null);

  // 3. Supported non-MAGI groups use the effective-dated federal rule records
  // while retaining each case's state or NYC jurisdiction as the resolution scope.
  const ssiCase = await setupMedicaidCase(call, medicaidPkg, baseMedicaidFacts, '2026-12-08', refreshedAdminCookie);
  const ssiRenewal = await call(`/api/program-cases/${ssiCase.id}/ex-parte-renewals`, {
    method: 'POST',
    as: refreshedAdminCookie,
    body: {
      effectiveOn: '2026-12-08',
      pathway: 'non_magi',
      coverageGroup: 'ssi',
      factProvenance: ['ssi_recipient', 'medicaid_ssi_eligible'].map((factName) => ({
        factName,
        value: true,
        sourceName: 'Current Medicaid case record',
        sourceScope: 'case_record',
        observedOn: '2026-12-01',
        verificationStatus: 'verified',
        reliable: true,
      })),
      unsupportedCriteria: [],
      otherBasesConsidered: true,
      summary: 'Current SSI receipt and state Medicaid linkage are verified.',
    },
  });
  assert.equal(ssiRenewal.status, 201, JSON.stringify(ssiRenewal.json));
  assert.equal(ssiRenewal.json.exParte.reviewOutcome, 'review_ready');
  assert.equal(ssiRenewal.json.exParte.coverageGroup, 'ssi');
  assert.equal(ssiRenewal.json.exParte.ruleCheck.applicableRules[1].ruleId, 'medicaid.renewal.non-magi-ssi-status');
  assert.equal(ssiRenewal.json.exParte.ruleCheck.applicableRules[1].sufficient, true);
  assert.ok(ssiRenewal.json.exParte.ruleCheck.legalBasis.some((entry) => entry.citation === '42 CFR § 435.120'));
  assert.equal(ssiRenewal.json.exParte.automaticEligibilityDecision, false);

  const medicallyNeedyCase = await setupMedicaidCase(
    call, medicaidPkg, baseMedicaidFacts, '2026-12-08', refreshedAdminCookie,
  );
  const medicallyNeedyRenewal = await call(
    `/api/program-cases/${medicallyNeedyCase.id}/ex-parte-renewals`,
    {
      method: 'POST',
      as: refreshedAdminCookie,
      body: {
        effectiveOn: '2026-12-08',
        pathway: 'non_magi',
        coverageGroup: 'medically_needy',
        factProvenance: [{
          factName: 'medicaid_medically_needy_eligible',
          value: true,
          sourceName: 'Current state Medicaid eligibility record',
          sourceScope: 'agency_authorized_source',
          observedOn: '2026-12-01',
          verificationStatus: 'verified',
          reliable: true,
        }],
        unsupportedCriteria: [],
        otherBasesConsidered: true,
        summary: 'Current medically needy status is verified from the authorized state record.',
      },
    },
  );
  assert.equal(medicallyNeedyRenewal.status, 201, JSON.stringify(medicallyNeedyRenewal.json));
  assert.equal(medicallyNeedyRenewal.json.exParte.reviewOutcome, 'review_ready');
  assert.equal(medicallyNeedyRenewal.json.exParte.ruleCheck.applicableRules[1].ruleId,
    'medicaid.renewal.non-magi-medically-needy-status');
  assert.equal(medicallyNeedyRenewal.json.exParte.ruleCheck.applicableRules[1].sufficient, true);
  assert.ok(medicallyNeedyRenewal.json.exParte.ruleCheck.legalBasis.some((entry) => entry.citation === '42 CFR § 435.301'));
  assert.equal(medicallyNeedyRenewal.json.exParte.automaticEligibilityDecision, false);

  const failedSsiRule = await evaluateMedicaidExParteRenewal({
    caseRow: { program_code: 'MEDICAID', jurisdiction_code: 'US' },
    pkg: medicaidPkg,
    reviewInput: validateExParteReviewInput({
      effectiveOn: '2026-12-08',
      pathway: 'non_magi',
      coverageGroup: 'ssi',
      factProvenance: ['ssi_recipient', 'medicaid_ssi_eligible'].map((factName) => ({
        factName,
        value: factName === 'ssi_recipient',
        sourceName: 'Current Medicaid case record',
        sourceScope: 'case_record',
        observedOn: '2026-12-01',
        verificationStatus: 'verified',
        reliable: true,
      })),
      unsupportedCriteria: [],
      otherBasesConsidered: true,
    }),
    actor: 'rule-test',
    reviewedAt: '2026-12-08T10:00:00.000Z',
    release: installedRelease,
  });
  assert.equal(failedSsiRule.reviewOutcome, 'staff_review_required');
  assert.equal(failedSsiRule.routingReason, 'non_magi_rule_not_satisfied');
  assert.equal(failedSsiRule.automaticEligibilityDecision, false);

  // 4. Conflicting/stale facts -> focused request -> resident response -> staff reruns ex parte check
  const conflictCase = await setupMedicaidCase(call, medicaidPkg, baseMedicaidFacts, '2026-12-08', refreshedAdminCookie);
  const conflictProvenance = fullProvenance.map((entry, idx) =>
    idx === 0
      ? { ...entry, verificationStatus: 'conflicting', reliable: false, sourceName: 'Agency-authorized wage match', sourceScope: 'agency_authorized_source' }
      : entry);
  const conflictExParte = await call(`/api/program-cases/${conflictCase.id}/ex-parte-renewals`, {
    method: 'POST',
    as: refreshedAdminCookie,
    body: {
      effectiveOn: '2026-12-08',
      pathway: 'magi',
      factProvenance: conflictProvenance,
      unsupportedCriteria: [],
      otherBasesConsidered: true,
      summary: 'Conflicting income verification requires focused resident clarification.',
    },
  });
  assert.equal(conflictExParte.status, 201, JSON.stringify(conflictExParte.json));
  assert.equal(conflictExParte.json.exParte.reviewOutcome, 'staff_review_required');
  assert.equal(conflictExParte.json.exParte.routingReason, 'conflicting_facts');
  assert.ok(conflictExParte.json.exParte.focusedRequestSuggestion.includes(conflictProvenance[0].factName));

  // Verify queue surfaces routing reason and next responsible role
  const queue = await call('/api/program-cases/lifecycle-queue', { as: refreshedAdminCookie });
  assert.equal(queue.status, 200);
  const queuedConflict = queue.json.events.find((item) => item.id === conflictExParte.json.id);
  assert.ok(queuedConflict);
  assert.equal(queuedConflict.initiationMode, 'agency_ex_parte');
  assert.equal(queuedConflict.exParteSummary.routingReason, 'conflicting_facts');
  assert.equal(queuedConflict.exParteSummary.nextResponsibleRole, 'caseworker');

  // Staff requests only the needed information
  const requested = await call(
    `/api/program-cases/${conflictCase.id}/lifecycle-events/${conflictExParte.json.id}/status`,
    {
      method: 'POST',
      as: refreshedAdminCookie,
      body: {
        version: conflictExParte.json.version,
        status: 'needs_information',
        note: 'Focused request issued for conflicting income record only.',
        residentInstructions: conflictExParte.json.exParte.focusedRequestSuggestion,
      },
    },
  );
  assert.equal(requested.status, 200, JSON.stringify(requested.json));

  // Resident signs in with access code, sees resident-safe ex parte summary (no staffNote), and responds
  const accessCode = await call(`/api/program-cases/${conflictCase.id}/access-code`, {
    method: 'POST', as: refreshedAdminCookie, body: {},
  });
  assert.equal(accessCode.status, 201, JSON.stringify(accessCode.json));
  const signedIn = await personSignIn(accessCode.json.personId, accessCode.json.code);
  assert.equal(signedIn.status, 200);
  const personCookie = signedIn.cookie;

  // Resident cannot invoke staff ex parte endpoint
  const residentExParteAttempt = await call(`/api/program-cases/${conflictCase.id}/ex-parte-renewals`, {
    method: 'POST',
    as: personCookie,
    body: { effectiveOn: '2026-12-08', pathway: 'magi', factProvenance: fullProvenance },
  });
  assert.equal(residentExParteAttempt.status, 401);

  const residentCase = await call(`/api/person/program-cases/${conflictCase.id}`, { as: personCookie });
  assert.equal(residentCase.status, 200);
  const residentEvent = residentCase.json.lifecycleEvents.find((event) => event.id === conflictExParte.json.id);
  assert.ok(residentEvent);
  assert.equal(residentEvent.staffNote, undefined);
  assert.equal(residentEvent.exParte.reviewedBy, undefined);

  clock.advanceHours(4);
  const laterAdminCookie = (await signIn('tester', TEST_PASSWORD)).cookie;
  const laterCode = await call(`/api/program-cases/${conflictCase.id}/access-code`, {
    method: 'POST', as: laterAdminCookie, body: {},
  });
  const laterPersonCookie = (await personSignIn(laterCode.json.personId, laterCode.json.code)).cookie;
  const updatedByResident = await call(
    `/api/person/program-cases/${conflictCase.id}/lifecycle-events/${conflictExParte.json.id}`,
    {
      method: 'PUT',
      as: laterPersonCookie,
      body: {
        version: requested.json.version,
        effectiveOn: '2026-12-08',
        summary: 'Provided clarification resolving the wage match conflict.',
        facts: {},
      },
    },
  );
  assert.equal(updatedByResident.status, 200, JSON.stringify(updatedByResident.json));
  const resubmitted = await call(
    `/api/person/program-cases/${conflictCase.id}/lifecycle-events/${conflictExParte.json.id}/submit`,
    {
      method: 'POST',
      as: laterPersonCookie,
      body: { version: updatedByResident.json.version },
    },
  );
  assert.equal(resubmitted.status, 200, JSON.stringify(resubmitted.json));

  // Staff reruns ex parte review with resolved provenance
  const rerun = await call(
    `/api/program-cases/${conflictCase.id}/lifecycle-events/${conflictExParte.json.id}/ex-parte-review`,
    {
      method: 'POST',
      as: laterAdminCookie,
      body: {
        version: resubmitted.json.version,
        effectiveOn: '2026-12-08',
        pathway: 'magi',
        factProvenance: fullProvenance,
        unsupportedCriteria: [],
        otherBasesConsidered: true,
        summary: 'Conflict resolved after focused resident response.',
      },
    },
  );
  assert.equal(rerun.status, 200, JSON.stringify(rerun.json));
  assert.equal(rerun.json.exParte.reviewOutcome, 'review_ready');
  assert.equal(rerun.json.exParte.routingReason, 'sufficient_reliable_information');

  // 5. Strict boundaries: SNAP case rejected, unauthorized source scope rejected, cross-agency isolated
  const snapCase = await call('/api/program-cases', {
    method: 'POST',
    as: laterAdminCookie,
    body: { packageId: snapPkg.id, policyDate: '2026-12-08' },
  });
  assert.equal(snapCase.status, 201);
  const snapExParteAttempt = await call(`/api/program-cases/${snapCase.json.id}/ex-parte-renewals`, {
    method: 'POST',
    as: laterAdminCookie,
    body: {
      effectiveOn: '2026-12-08',
      pathway: 'magi',
      factProvenance: fullProvenance,
      unsupportedCriteria: [],
      otherBasesConsidered: false,
      summary: 'Should not run on SNAP.',
    },
  });
  assert.equal(snapExParteAttempt.status, 409);
  assert.equal(snapExParteAttempt.json.error, 'program_medicaid_ex_parte_only');

  const unauthorizedSourceAttempt = await call(`/api/program-cases/${magiCase.id}/ex-parte-renewals`, {
    method: 'POST',
    as: laterAdminCookie,
    body: {
      effectiveOn: '2026-12-08',
      pathway: 'magi',
      factProvenance: [{
        factName: 'reliableAgencyInformationAvailable',
        value: true,
        sourceName: 'SNAP case record',
        sourceScope: 'other_program',
        observedOn: '2026-12-01',
        verificationStatus: 'verified',
        reliable: true,
      }],
    },
  });
  assert.equal(unauthorizedSourceAttempt.status, 400);
  assert.equal(unauthorizedSourceAttempt.json.error, 'invalid_ex_parte_source_scope');

  // 5. Operational reporting with defined counts, denominators, elapsed times, and no projected savings
  const report = await call('/api/program-cases/renewal-report', { as: laterAdminCookie });
  assert.equal(report.status, 200, JSON.stringify(report.json));
  assert.equal(report.json.counts.totalRenewals, 5);
  assert.equal(report.json.counts.exParteInitiated, 5);
  assert.equal(report.json.counts.residentInitiated, 0);
  assert.equal(report.json.counts.exParteReviewReady, 4);
  assert.equal(report.json.counts.exParteRoutedToStaff, 1);
  assert.equal(report.json.counts.informationRequested, 1);
  assert.equal(report.json.counts.processed, 1);
  assert.equal(report.json.counts.unresolved, 4);
  assert.equal(report.json.counts.staffDecisionsRecorded, 1);
  assert.equal(report.json.denominators.renewalPathRate, 5);
  assert.equal(report.json.denominators.exParteOutcomeRate, 5);
  assert.equal(report.json.elapsedProcessingHours.renewalStartToProcessed.count, 1);
  assert.equal(report.json.elapsedProcessingHours.renewalStartToProcessed.medianHours, 2);
  assert.equal(report.json.elapsedProcessingHours.informationRequestToResubmission.count, 1);
  assert.equal(report.json.elapsedProcessingHours.informationRequestToResubmission.medianHours, 4);
  assert.equal(report.json.projectedSavingsIncluded, false);
  assert.equal(report.json.inferredStaffHoursSaved, null);

  // Second agency cannot see first agency's renewals or report counts
  const laterSecondAgencyCookie = (await signIn('tester', TEST_PASSWORD, secondAgencyHost)).cookie;
  const agencyBReport = await call('/api/program-cases/renewal-report', {
    as: laterSecondAgencyCookie,
    headers: { host: secondAgencyHost },
  });
  assert.equal(agencyBReport.status, 200);
  assert.equal(agencyBReport.json.counts.totalRenewals, 0);

  // Audit chain remains intact
  assert.equal(verifyAuditLog(db).ok, true);
});
