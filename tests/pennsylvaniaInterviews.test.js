import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startTestServer } from './helpers/startTestServer.js';
import { evaluateCondition } from '../public/interview-conditions.js';
import { interviewFieldsAtStep, nextInterviewStep } from '../public/application-navigation.js';
import { buildUnifiedInterview, evaluateAdaptiveInterview } from '../src/interviews/adaptiveInterviewEngine.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

const OWNER = 'user_PaInterviewOwner';

async function platformWithOwner() {
  const control = await createPostgresPlatformFixture();
  const platform = control.platform;
  const setup = await platform.issueSetup();
  await platform.claim({ code: setup.code }, OWNER);
  return { control, platform };
}

test('condition evaluator handles adaptive numeric, choice, and compound predicates', () => {
  assert.equal(evaluateCondition({ fact: 'children', gt: 0 }, { children: '2' }), true);
  assert.equal(evaluateCondition({ fact: 'children', gt: 0 }, { children: '0' }), false);
  assert.equal(evaluateCondition({ fact: 'children', gt: 0 }, { children: '' }), false);
  assert.equal(evaluateCondition({ fact: 'housingType', in: ['Rent', 'Own'] }, { housingType: 'Rent' }), true);
  assert.equal(evaluateCondition({ fact: 'housingType', in: ['Rent', 'Own'] }, { housingType: 'No fixed address' }), false);
  assert.equal(evaluateCondition({ fact: 'applicantAge', gte: 65 }, { applicantAge: '65' }), true);
  assert.equal(evaluateCondition({ fact: 'applicantAge', gte: 65 }, { applicantAge: '64' }), false);
  assert.equal(
    evaluateCondition({
      any: [{ fact: 'applicantAge', gte: 65 }, { fact: 'hasOlderAdultOrDisability', equals: 'Yes' }],
    }, { applicantAge: '40', hasOlderAdultOrDisability: 'Yes' }),
    true,
  );
});

test('standalone PA interviews cover active benefit and tax programs including WIC and PACE with adaptive branching', async () => {
  const { control, platform } = await platformWithOwner();
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
  });
  try {
    const wicPage = await app.call('/interviews/pa/wic');
    assert.equal(wicPage.status, 200);
    const wic = await app.call('/api/interviews/pa/wic');
    assert.equal(wic.status, 200);
    assert.equal(wic.json.mode, 'standalone');
    assert.equal(wic.json.program.code, 'wic');
    assert.equal(wic.json.program.agency.serviceKey, 'pa-health');
    assert.ok(wic.json.program.ruleCoverage.jurisdictionRuleCount >= 1);
    assert.ok(wic.json.program.ruleCoverage.federalRuleCount >= 1);
    assert.equal(wic.json.program.ruleCoverage.status, 'shared-rules-backed');

    const wicAdjunctYes = await app.call('/api/interviews/pa/evaluate', {
      method: 'POST',
      body: {
        mode: 'standalone',
        programCode: 'wic',
        answers: { wicAdjunctProgramEnrolled: 'Yes', children: '1' },
      },
    });
    assert.equal(wicAdjunctYes.status, 200);
    assert.ok(wicAdjunctYes.json.visibleFieldKeys.includes('wicAdjunctProgramsList'));
    assert.ok(!wicAdjunctYes.json.visibleFieldKeys.includes('wicNeedsIncomeCheck'));
    assert.ok(wicAdjunctYes.json.programSummaries[0].notes.some((note) => note.includes('7 CFR 246.7(d)(2)(vi)')));

    const wicAdjunctNo = await app.call('/api/interviews/pa/evaluate', {
      method: 'POST',
      body: {
        mode: 'standalone',
        programCode: 'wic',
        answers: { wicAdjunctProgramEnrolled: 'No', children: '1' },
      },
    });
    assert.equal(wicAdjunctNo.status, 200);
    assert.ok(!wicAdjunctNo.json.visibleFieldKeys.includes('wicAdjunctProgramsList'));
    assert.ok(wicAdjunctNo.json.visibleFieldKeys.includes('wicNeedsIncomeCheck'));

    const pacePage = await app.call('/interviews/pa/pace');
    assert.equal(pacePage.status, 200);
    const pace = await app.call('/api/interviews/pa/pace');
    assert.equal(pace.status, 200);
    assert.equal(pace.json.program.code, 'pace');
    assert.equal(pace.json.program.agency.serviceKey, 'pa-aging');
    assert.equal(pace.json.program.ruleCoverage.status, 'shared-rules-backed');
    assert.equal(pace.json.program.ruleCoverage.jurisdictionRuleCount, 1);
    assert.ok(pace.json.program.ruleCoverage.citationCount > 0);
    assert.ok(pace.json.program.ruleCoverage.citations.some(({ url }) => url.includes('pa.gov')));

    const paceSenior = await app.call('/api/interviews/pa/evaluate', {
      method: 'POST',
      body: {
        mode: 'standalone',
        programCode: 'pace',
        answers: { applicantAge: '68', pacePaResidency90Days: 'Yes' },
      },
    });
    assert.equal(paceSenior.status, 200);
    assert.ok(paceSenior.json.visibleFieldKeys.includes('paceMedicarePartDStatus'));

    const paceUnder65 = await app.call('/api/interviews/pa/evaluate', {
      method: 'POST',
      body: {
        mode: 'standalone',
        programCode: 'pace',
        answers: { applicantAge: '55', pacePaResidency90Days: 'Yes' },
      },
    });
    assert.equal(paceUnder65.status, 200);
    assert.ok(!paceUnder65.json.visibleFieldKeys.includes('paceMedicarePartDStatus'));
    assert.ok(paceUnder65.json.programSummaries[0].notes.some((note) => note.includes('under 65')));

    for (const code of ['snap', 'medicaid', 'tanf', 'liheap', 'unemployment-insurance', 'tax-pa40', 'wptc', 'tax-forgiveness', 'child-dependent-care-credit', 'ptrr', 'spbp', 'crdp']) {
      const response = await app.call(`/api/interviews/pa/${code}`);
      assert.equal(response.status, 200, `Expected 200 for standalone PA interview ${code}`);
      assert.equal(response.json.program.code, code);
    }
    for (const code of ['pace', 'ptrr', 'spbp', 'crdp']) {
      const response = await app.call(`/api/interviews/pa/${code}`);
      const coverage = response.json.program.ruleCoverage;
      assert.equal(coverage.status, 'shared-rules-backed', `${code} should use the database-loaded shared rule`);
      assert.equal(coverage.jurisdictionRuleCount, 1);
      assert.ok(coverage.citationCount > 0, `${code} should surface source citations`);
      assert.ok(coverage.citations.every(({ citation, url }) => citation && url?.startsWith('https://')));
    }
  } finally {
    await app.close();
    await control.close();
  }
});

test('unified PA multi-benefit and tax interview dynamically adapts follow-up questions and excludes unresolved scopes', async () => {
  const { control, platform } = await platformWithOwner();
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
  });
  try {
    const dhsAgency = (await platform.listAgencyRegistry(OWNER, { status: 'all', limit: 100 })).records
      .find((agency) => agency.localService?.serviceKey === 'pa-dhs');
    await platform.addAgencyUnresolvedScope(dhsAgency.agencyId, {
      programCode: 'pending-demo-program',
      jurisdictionCode: 'pa',
      sourceUrl: 'https://example.invalid/pa-dhs-pending',
      citation: 'Test pending authority note',
      quote: 'Authority pending verification.',
      sourceCheckedOn: '2026-12-09',
      reason: 'Primary source does not yet establish the administrative role.',
    }, OWNER);

    const page = await app.call('/interviews/pa');
    assert.equal(page.status, 200);
    const unified = await app.call('/api/interviews/pa');
    assert.equal(unified.status, 200);
    assert.equal(unified.json.mode, 'unified');
    const availableCodes = unified.json.availablePrograms.map((program) => program.code);
    assert.ok(availableCodes.includes('snap'));
    assert.ok(availableCodes.includes('wic'));
    assert.ok(availableCodes.includes('pace'));
    assert.ok(availableCodes.includes('tax-pa40'));
    assert.ok(availableCodes.includes('wptc'));
    assert.ok(availableCodes.includes('ptrr'));

    const unresolvedCodes = unified.json.unresolvedPrograms.map((program) => program.programCode);
    for (const resolved of ['chip', 'child-care-assistance-ccdf', 'options', 'caregiver-support', 'pacenet']) {
      assert.ok(!unresolvedCodes.includes(resolved), `Resolved ${resolved} must not appear in unresolvedPrograms`);
    }
    assert.ok(unresolvedCodes.includes('pending-demo-program'), 'Expected pending-demo-program in unresolvedPrograms');
    assert.ok(!availableCodes.includes('pending-demo-program'), 'Unresolved pending-demo-program must not be selectable');

    const renterFamilyWithTax = await app.call('/api/interviews/pa/evaluate', {
      method: 'POST',
      body: {
        mode: 'unified',
        selectedPrograms: ['snap', 'wptc', 'child-dependent-care-credit', 'ptrr'],
        answers: {
          applicantAge: '67',
          householdSize: '3',
          children: '2',
          employmentStatus: 'Employed',
          grossMonthlyIncome: '1400',
          housingType: 'Rent',
          wptcClaimingFederalEitc: 'Yes',
          taxHasInvestmentIncome: 'Yes',
          taxPaidChildCareExpenses: 'Yes',
        },
      },
    });
    assert.equal(renterFamilyWithTax.status, 200);
    const visible = renterFamilyWithTax.json.visibleFieldKeys;
    assert.ok(visible.includes('monthlyRent'));
    assert.ok(visible.includes('ptrrAnnualRentPaid'));
    assert.ok(!visible.includes('ptrrAnnualPropertyTaxPaid'));
    assert.ok(visible.includes('snapDependentCareExpenses'));
    assert.ok(visible.includes('snapExpeditedLiquidResources'));
    assert.ok(visible.includes('taxInvestmentIncomeAnnual'));
    assert.ok(visible.includes('taxAnnualChildCareExpenses'));
    assert.ok(renterFamilyWithTax.json.recommendedPrograms.some((rec) => rec.code === 'pace'));

    const unhousedUnemployed = await app.call('/api/interviews/pa/evaluate', {
      method: 'POST',
      body: {
        mode: 'unified',
        selectedPrograms: ['snap', 'ptrr'],
        answers: {
          applicantAge: '30',
          householdSize: '1',
          children: '0',
          employmentStatus: 'Not employed',
          grossMonthlyIncome: '0',
          housingType: 'No fixed address',
        },
      },
    });
    assert.equal(unhousedUnemployed.status, 200);
    const unhousedVisible = unhousedUnemployed.json.visibleFieldKeys;
    assert.ok(!unhousedVisible.includes('monthlyRent'));
    assert.ok(!unhousedVisible.includes('ptrrAnnualRentPaid'));
    assert.ok(!unhousedVisible.includes('ptrrAnnualPropertyTaxPaid'));
    assert.ok(!unhousedVisible.includes('snapDependentCareExpenses'));
    assert.ok(unhousedUnemployed.json.recommendedPrograms.some((rec) => rec.code === 'unemployment-insurance'));

    const stepFields = interviewFieldsAtStep(unified.json, 4, ['snap'], { housingType: 'No fixed address' });
    assert.deepEqual(stepFields.map((field) => field.key), ['housingType']);
    const nextStep = nextInterviewStep(unified.json, 4, ['snap'], 1, { housingType: 'No fixed address' });
    assert.ok(nextStep > 4);
  } finally {
    await app.close();
    await control.close();
  }
});

test('agency service routes connect workflows only where the registry confirms active authority', async () => {
  const { control, platform } = await platformWithOwner();
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
  });
  try {
    const dhsAgency = (await platform.listAgencyRegistry(OWNER, { status: 'all', limit: 100 })).records
      .find((agency) => agency.localService?.serviceKey === 'pa-dhs');
    await platform.addAgencyUnresolvedScope(dhsAgency.agencyId, {
      programCode: 'pending-demo-program',
      jurisdictionCode: 'pa',
      sourceUrl: 'https://example.invalid/pa-dhs-pending',
      citation: 'Test pending authority note',
      quote: 'Authority pending verification.',
      sourceCheckedOn: '2026-12-09',
      reason: 'Primary source does not yet establish the administrative role.',
    }, OWNER);

    const dhs = await app.call('/api/agency-services/pa-dhs');
    assert.equal(dhs.status, 200);
    const snapProgram = dhs.json.programs.find((item) => item.programCode === 'snap');
    assert.equal(snapProgram.workflowEligible, true);
    assert.equal(snapProgram.interviewRoute, '/agency-services/pa-dhs/interviews/snap');
    assert.ok(dhs.json.programs.some((item) => item.programCode === 'chip'));
    assert.ok(dhs.json.unresolvedPrograms.some((item) => item.programCode === 'pending-demo-program'
      && item.workflowEligible === false && item.interviewRoute === null));

    // Active authority confirmed: succeeds
    assert.equal((await app.call('/agency-services/pa-health/interviews/wic')).status, 200);
    assert.equal((await app.call('/api/agency-services/pa-health/interviews/wic')).status, 200);
    assert.equal((await app.call('/agency-services/pa-aging/interviews/pace')).status, 200);
    assert.equal((await app.call('/api/agency-services/pa-aging/interviews/pace')).status, 200);
    assert.equal((await app.call('/api/agency-services/pa-revenue/interviews/wptc')).status, 200);

    // Unresolved authority gaps: fail closed with 404
    const pendingOnDhs = await app.call('/api/agency-services/pa-dhs/interviews/pending-demo-program');
    assert.equal(pendingOnDhs.status, 404);
    assert.equal(pendingOnDhs.json.error, 'agency_program_authority_required');
    assert.equal((await app.call('/agency-services/pa-dhs/interviews/pending-demo-program')).status, 404);

    // Cross-agency mismatch: WIC is pa-health, not pa-dhs -> 404
    const wicOnDhs = await app.call('/api/agency-services/pa-dhs/interviews/wic');
    assert.equal(wicOnDhs.status, 404);
    assert.equal(wicOnDhs.json.error, 'agency_program_authority_required');

    // Retiring an agency service immediately disconnects its interview routes
    const healthAgency = (await platform.listAgencyRegistry(OWNER, { status: 'all', limit: 100 })).records
      .find((agency) => agency.localService?.serviceKey === 'pa-health');
    await platform.agencyRegistry.updateService(healthAgency.agencyId, {
      serviceKey: 'pa-health',
      serviceName: healthAgency.localService.serviceName,
      status: 'unavailable',
    }, OWNER);
    assert.equal((await app.call('/api/agency-services/pa-health/interviews/wic')).status, 404);
    assert.equal((await app.call('/agency-services/pa-health/interviews/wic')).status, 404);

    // Unknown jurisdiction returns 404 cleanly
    assert.equal((await app.call('/api/interviews/zz')).status, 404);
    assert.equal((await app.call('/interviews/zz')).status, 404);
  } finally {
    await app.close();
    await control.close();
  }
});

test('white-label agency packs onboard another jurisdiction with zero code changes', async () => {
  const { control, platform } = await platformWithOwner();
  const tempPacks = mkdtempSync(join(tmpdir(), 'agency-packs-'));
  try {
    copyFileSync('config/agency-packs/core.json', join(tempPacks, 'core.json'));
    writeFileSync(join(tempPacks, 'md.json'), JSON.stringify({
      schemaVersion: 1,
      jurisdictionCode: 'MD',
      jurisdictionName: 'Maryland',
      unifiedTitle: 'Maryland Unified Benefits Interview',
      unifiedSubtitle: 'White-label Maryland agency pack.',
      recommendations: [
        {
          programCode: 'snap',
          when: { fact: 'grossMonthlyIncome', lte: 2000 },
          reason: 'Reported monthly income may qualify for SNAP screening.',
        },
      ],
      programs: {
        snap: {
          name: 'Maryland SNAP',
          domain: 'benefits',
          category: 'Food assistance',
          sharedRulePrograms: ['snap'],
          questionCatalogCodes: ['MD_SNAP'],
          summary: 'Maryland food assistance.',
          questions: [
            {
              key: 'mdSnapQuickCheck',
              step: 'program',
              label: 'Do you live in Maryland?',
              type: 'choice',
              options: ['Yes', 'No'],
            },
          ],
          guidanceRules: [
            {
              when: { fact: 'mdSnapQuickCheck', equals: 'Yes' },
              note: 'Maryland SNAP intake ready for staff review.',
            },
          ],
        },
      },
    }));

    const evidence = {
      sourceUrl: 'https://example.invalid/md-dhs',
      citation: 'Maryland DHS authority',
      quote: 'Maryland Department of Human Services administers SNAP statewide.',
      sourceCheckedOn: '2026-12-08',
    };
    const created = await platform.agencyRegistry.create({
      legalName: 'Maryland Department of Human Services',
      displayName: 'Maryland DHS',
      identitySourceUrl: evidence.sourceUrl,
      identityCitation: evidence.citation,
      identityQuote: evidence.quote,
      identityCheckedOn: evidence.sourceCheckedOn,
    }, OWNER);
    await platform.agencyRegistry.addProgramRelationship(created.agencyId, {
      agencyRole: 'program_administrator',
      programCode: 'snap',
      jurisdictionCode: 'md',
      ...evidence,
    }, OWNER);
    await platform.agencyRegistry.addJurisdictionAuthority(created.agencyId, {
      programCode: 'snap',
      jurisdictionCode: 'md',
      scope: 'statewide',
      ...evidence,
    }, OWNER);
    await platform.agencyRegistry.updateService(created.agencyId, {
      serviceKey: 'md-dhs',
      serviceName: 'Maryland DHS service',
      status: 'configured',
    }, OWNER);

    const unified = await buildUnifiedInterview({
      agencyRegistry: platform.agencyRegistry,
      jurisdictionCode: 'md',
      packsDir: tempPacks,
    });
    assert.equal(unified.jurisdictionCode, 'MD');
    assert.equal(unified.title, 'Maryland Unified Benefits Interview');
    assert.equal(unified.availablePrograms.length, 1);
    assert.equal(unified.availablePrograms[0].code, 'snap');
    assert.ok(unified.availablePrograms[0].ruleCoverage.jurisdictionRuleCount >= 1);

    const evaluated = evaluateAdaptiveInterview({
      definition: unified,
      selectedPrograms: ['snap'],
      answers: { mdSnapQuickCheck: 'Yes', grossMonthlyIncome: '1200' },
    });
    assert.ok(evaluated.programSummaries[0].notes.includes('Maryland SNAP intake ready for staff review.'));
  } finally {
    rmSync(tempPacks, { recursive: true, force: true });
    await control.close();
  }
});
