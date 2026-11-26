import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createAgencyProfile, listAgencyProfiles, validateAgencyRuleSetBindings } from '../src/eligibility/agencyProfile.js';
import { createIeeAdapterRegistry } from '../src/eligibility/adapterRegistry.js';
import { createSyntheticSnapAdapter } from '../src/eligibility/syntheticSnapAdapter.js';

const config = JSON.parse(readFileSync(new URL('../config/iee-agency-profiles.json', import.meta.url), 'utf8'));
const [profile, alternateProfile] = config.profiles;
const fy2027Rules = JSON.parse(readFileSync(new URL('../rules/snap-fy2027.json', import.meta.url), 'utf8'));
const ruleSetIdsByProgram = {
  SNAP: [{ id: fy2027Rules.id, stateCodes: fy2027Rules.stateCodes }],
  MEDICAID: [],
};

function registryFor(profiles = [profile], adapters = [createSyntheticSnapAdapter()]) {
  return createIeeAdapterRegistry({ profiles, adapters, ruleSetIdsByProgram });
}

test('agency profiles validate and freeze tenant branding and independent program bindings', () => {
  const validated = createAgencyProfile(profile);
  assert.equal(validated.agencyId, 'synthetic-demo');
  assert.equal(validated.programs.SNAP.enabled, true);
  assert.equal(validated.programs.MEDICAID.enabled, false);
  assert.ok(Object.isFrozen(validated));
  assert.ok(Object.isFrozen(validated.branding));
});

test('program and jurisdiction code casing does not change agency rule bindings', () => {
  const lowercaseProfile = createAgencyProfile({
    ...profile,
    stateCode: profile.stateCode.toLowerCase(),
    programs: Object.fromEntries(Object.entries(profile.programs).map(([code, configValue]) => [code.toLowerCase(), configValue])),
  });
  assert.equal(lowercaseProfile.stateCode, profile.stateCode);
  assert.deepEqual(Object.keys(lowercaseProfile.programs), ['SNAP', 'MEDICAID']);
  const lowercaseRuleSets = {
    snap: ruleSetIdsByProgram.SNAP.map((ruleSet) => ({
      ...ruleSet, stateCodes: ruleSet.stateCodes.map((code) => code.toLowerCase()),
    })),
    medicaid: [],
  };
  assert.equal(validateAgencyRuleSetBindings([lowercaseProfile], lowercaseRuleSets), true);
  assert.throws(() => createAgencyProfile({
    ...profile, programs: { ...profile.programs, snap: profile.programs.SNAP },
  }), { code: 'invalid_agency_profile' });
});

test('agency profiles reject unsafe IDs, CSS values, live profiles without a state, and unknown fields', () => {
  for (const changed of [
    { ...profile, agencyId: '../other-agency' },
    { ...profile, branding: { ...profile.branding, primaryColor: 'url(javascript:alert(1))' } },
    { ...profile, branding: { ...profile.branding, primaryColor: '#FFFFFF' } },
    { ...profile, branding: { ...profile.branding, primaryColor: '#F0F0F0' } },
    { ...profile, hostnames: ['*.agency.example.gov'] },
    { ...profile, environment: 'live', stateCode: null },
    { ...profile, unexpectedlyEnabled: true },
    { ...profile, programs: { ...profile.programs, SNAP: { ...profile.programs.SNAP, ieeAdapterId: '../adapter' } } },
  ]) {
    assert.throws(() => createAgencyProfile(changed), { code: 'invalid_agency_profile' });
  }
});

test('the registry keeps white-label profiles and their synthetic cases separate by agency', async () => {
  const registry = registryFor([profile, alternateProfile]);
  assert.equal(registry.agencyProfiles[0].branding.primaryColor, '#005EA8');
  assert.equal(registry.agencyProfiles[1].branding.primaryColor, '#303B52');
  assert.deepEqual(await registry.readCase({
    agencyId: 'synthetic-demo',
    program: 'snap',
    externalCaseId: 'synthetic-case-001',
  }), {
    externalCaseId: 'synthetic-case-001',
    program: 'SNAP',
    caseStatus: 'open',
  });
  await assert.rejects(
    registry.readCase({ agencyId: 'synthetic-demo', program: 'SNAP', externalCaseId: 'synthetic-case-004' }),
    { code: 'synthetic_case_not_found' },
  );
  assert.equal((await registry.readCase({
    agencyId: 'synthetic-alt',
    program: 'SNAP',
    externalCaseId: 'synthetic-case-001',
  })).caseStatus, 'open');
});

test('income verification submissions are synthetic, minimal, and idempotent per agency', async () => {
  const registry = registryFor([profile, alternateProfile]);
  const request = {
    agencyId: 'synthetic-demo',
    program: 'SNAP',
    externalCaseId: 'synthetic-case-001',
    status: 'verified',
    idempotencyKey: 'synthetic-request-001',
  };
  const first = await registry.submitIncomeVerification(request);
  const replay = await registry.submitIncomeVerification(request);
  assert.deepEqual(replay, first);
  assert.deepEqual(Object.keys(first).sort(), ['accepted', 'externalCaseId', 'program', 'receiptId']);
  assert.match(first.receiptId, /^synthetic-receipt-/);
  const secondAgency = await registry.submitIncomeVerification({ ...request, agencyId: 'synthetic-alt' });
  assert.notEqual(secondAgency.receiptId, first.receiptId);
});

test('Medicaid is explicitly disabled rather than falling back to a SNAP adapter', async () => {
  const registry = registryFor();
  await assert.rejects(
    registry.readCase({ agencyId: 'synthetic-demo', program: 'MEDICAID', externalCaseId: 'synthetic-case-001' }),
    { code: 'program_not_enabled' },
  );
});

test('the registry fails closed for unknown agencies, programs, and cross-program bindings', async () => {
  const registry = registryFor();
  await assert.rejects(
    registry.readCase({ agencyId: 'unknown-agency', program: 'SNAP', externalCaseId: 'synthetic-case-001' }),
    { code: 'unknown_agency' },
  );
  await assert.rejects(
    registry.readCase({ agencyId: 'synthetic-demo', program: 'UNKNOWN', externalCaseId: 'synthetic-case-001' }),
    { code: 'invalid_iee_request' },
  );
  const mismatchedProfile = {
    ...profile,
    programs: {
      ...profile.programs,
      SNAP: { ...profile.programs.SNAP, ieeAdapterId: 'future-medicaid' },
    },
  };
  const mismatched = registryFor([mismatchedProfile], [{
    id: 'future-medicaid',
    program: 'MEDICAID',
    environment: 'synthetic',
    readCase: async () => ({}),
    submitIncomeVerification: async () => ({}),
  }]);
  await assert.rejects(
    mismatched.readCase({ agencyId: 'synthetic-demo', program: 'SNAP', externalCaseId: 'synthetic-case-001' }),
    { code: 'iee_adapter_mismatch' },
  );
});

test('adapter responses are validated and unexpected external fields are rejected', async () => {
  const registry = registryFor([profile], [{
    id: 'synthetic-snap',
    program: 'SNAP',
    environment: 'synthetic',
    readCase: async () => ({
      externalCaseId: 'synthetic-case-001',
      program: 'SNAP',
      caseStatus: 'open',
      applicantName: 'must not pass through',
    }),
    submitIncomeVerification: async () => ({}),
  }]);
  await assert.rejects(
    registry.readCase({ agencyId: 'synthetic-demo', program: 'SNAP', externalCaseId: 'synthetic-case-001' }),
    { code: 'invalid_iee_response' },
  );
});

test('provider requests contain only validated fields and malformed request objects are rejected', async () => {
  const received = [];
  const registry = registryFor([profile], [{
    id: 'synthetic-snap',
    program: 'SNAP',
    environment: 'synthetic',
    readCase: async (request) => {
      received.push(request);
      return { externalCaseId: request.externalCaseId, program: 'SNAP', caseStatus: 'open' };
    },
    submitIncomeVerification: async (request) => {
      received.push(request);
      return {
        externalCaseId: request.externalCaseId,
        program: 'SNAP',
        accepted: true,
        receiptId: 'synthetic-receipt-1',
      };
    },
  }]);
  await registry.readCase({
    agencyId: 'synthetic-demo',
    program: 'SNAP',
    externalCaseId: 'synthetic-case-001',
    applicantName: 'must not reach provider',
  });
  await registry.submitIncomeVerification({
    agencyId: 'synthetic-demo',
    program: 'SNAP',
    externalCaseId: 'synthetic-case-001',
    status: 'verified',
    idempotencyKey: 'synthetic-request-005',
    householdIncome: 999999,
  });
  assert.deepEqual(received, [
    { agencyId: 'synthetic-demo', externalCaseId: 'synthetic-case-001' },
    {
      agencyId: 'synthetic-demo',
      externalCaseId: 'synthetic-case-001',
      status: 'verified',
      idempotencyKey: 'synthetic-request-005',
    },
  ]);
  await assert.rejects(registry.readCase(null), { code: 'invalid_iee_request' });
  await assert.rejects(registry.submitIncomeVerification([]), { code: 'invalid_iee_request' });
});

test('malformed submission responses and unbound or wrong-environment adapters fail closed', async () => {
  const badResponse = registryFor([profile], [{
    id: 'synthetic-snap',
    program: 'SNAP',
    environment: 'synthetic',
    readCase: async () => ({
      externalCaseId: 'synthetic-case-001',
      program: 'SNAP',
      caseStatus: 'open',
    }),
    submitIncomeVerification: async () => ({
      externalCaseId: 'synthetic-case-001',
      program: 'SNAP',
      accepted: true,
      receiptId: 'synthetic-receipt-1',
      applicantName: 'must not pass through',
    }),
  }]);
  await assert.rejects(
    badResponse.submitIncomeVerification({
      agencyId: 'synthetic-demo',
      program: 'SNAP',
      externalCaseId: 'synthetic-case-001',
      status: 'verified',
      idempotencyKey: 'synthetic-request-006',
    }),
    { code: 'invalid_iee_response' },
  );

  const missing = registryFor([profile], []);
  await assert.rejects(
    missing.readCase({ agencyId: 'synthetic-demo', program: 'SNAP', externalCaseId: 'synthetic-case-001' }),
    { code: 'iee_adapter_mismatch' },
  );
  const wrongEnvironment = registryFor([profile], [{
    id: 'synthetic-snap',
    program: 'SNAP',
    environment: 'live',
    readCase: async () => ({}),
    submitIncomeVerification: async () => ({}),
  }]);
  await assert.rejects(
    wrongEnvironment.readCase({ agencyId: 'synthetic-demo', program: 'SNAP', externalCaseId: 'synthetic-case-001' }),
    { code: 'iee_adapter_mismatch' },
  );
});

test('duplicate agency and adapter IDs are rejected', () => {
  assert.throws(() => listAgencyProfiles([profile, profile]), { code: 'invalid_agency_profile' });
  assert.throws(() => listAgencyProfiles([profile, { ...alternateProfile, hostnames: profile.hostnames }]), { code: 'invalid_agency_profile' });
  assert.throws(() => registryFor([profile], [createSyntheticSnapAdapter(), createSyntheticSnapAdapter()]), {
    code: 'duplicate_iee_adapter',
  });
});

test('enabled program bindings must name a rule set for that program', () => {
  const mixedProgram = {
    ...profile,
    programs: {
      ...profile.programs,
      MEDICAID: {
        enabled: true,
        ieeAdapterId: 'future-medicaid',
        ruleSetId: 'snap-fy2027-48-states-dc',
      },
    },
  };
  assert.throws(
    () => validateAgencyRuleSetBindings([mixedProgram], ruleSetIdsByProgram),
    { code: 'agency_ruleset_not_supported' },
  );
  assert.throws(
    () => validateAgencyRuleSetBindings([{ ...profile, stateCode: 'HI' }], ruleSetIdsByProgram),
    { code: 'agency_ruleset_jurisdiction_mismatch' },
  );
  assert.equal(validateAgencyRuleSetBindings([{ ...profile, stateCode: 'MD' }], ruleSetIdsByProgram), true);
  assert.throws(
    () => createIeeAdapterRegistry({ profiles: [profile], adapters: [createSyntheticSnapAdapter()] }),
    { code: 'invalid_agency_profile' },
  );
});

test('malformed IDs, statuses, and idempotency keys are rejected', async () => {
  const registry = registryFor();
  await assert.rejects(
    registry.submitIncomeVerification({
      agencyId: 'synthetic-demo',
      program: 'SNAP',
      externalCaseId: '../../private',
      status: 'verified',
      idempotencyKey: 'synthetic-request-002',
    }),
    { code: 'invalid_iee_request' },
  );
  await assert.rejects(
    registry.submitIncomeVerification({
      agencyId: 'synthetic-demo',
      program: 'SNAP',
      externalCaseId: 'synthetic-case-001',
      status: 'approve',
      idempotencyKey: 'synthetic-request-003',
    }),
    { code: 'invalid_iee_request' },
  );
  await assert.rejects(
    registry.submitIncomeVerification({
      agencyId: 'synthetic-demo',
      program: 'SNAP',
      externalCaseId: 'synthetic-case-001',
      status: 'verified',
      idempotencyKey: 'bad',
    }),
    { code: 'invalid_iee_request' },
  );
});

test('a reused idempotency key cannot silently replay a different synthetic decision', async () => {
  const adapter = createSyntheticSnapAdapter();
  await adapter.submitIncomeVerification({
    agencyId: 'synthetic-demo',
    externalCaseId: 'synthetic-case-001',
    status: 'verified',
    idempotencyKey: 'synthetic-request-004',
  });
  await assert.rejects(
    adapter.submitIncomeVerification({
      agencyId: 'synthetic-demo',
      externalCaseId: 'synthetic-case-001',
      status: 'insufficient_evidence',
      idempotencyKey: 'synthetic-request-004',
    }),
    { code: 'idempotency_conflict' },
  );
});
