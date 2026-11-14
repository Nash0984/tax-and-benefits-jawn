import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function verifyDataset(directory) {
  const root = resolve(directory);
  const read = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'));
  const rows = (name) => readFileSync(join(root, name), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const manifest = read('manifest.json');
  assert.equal(manifest.synthetic, true);
  assert.equal(manifest.legalOracle, false);
  assert.equal(manifest.loadedIntoApplication, false);
  for (const [name, digest] of Object.entries(manifest.sha256)) {
    assert(!isAbsolute(name) && !name.split(/[\\/]/).includes('..'), 'Unsafe manifest path');
    assert.equal(createHash('sha256').update(readFileSync(join(root, name))).digest('hex'), digest, `Checksum mismatch: ${name}`);
  }
  const agencies = read('agencies.json');
  const records = rows('records.jsonl'), documents = rows('documents.jsonl'), checks = rows('checks.jsonl');
  const events = rows('events.jsonl'), access = rows('access.jsonl');
  const index = new Map(records.map((r) => [r.id, r]));
  assert.equal(index.size, records.length, 'Duplicate record identifiers');
  const unique = (values, label) => assert.equal(new Set(values).size, values.length, `Duplicate ${label}`);
  unique(documents.map((d) => d.id), 'document IDs');
  unique(records.flatMap((r) => r.members.map((m) => m.id)), 'person IDs');
  unique(records.map((r) => r.householdId), 'household IDs');
  unique(checks.map((c) => c.recordId), 'expectations');
  const groupedDocs = new Map();
  for (const doc of documents) {
    const record = index.get(doc.recordId);
    assert(record, 'Dangling evidence record');
    assert.equal(doc.synthetic, true);
    assert.equal(doc.agencyId, record.agencyId);
    assert.equal(doc.program, record.program);
    const group = groupedDocs.get(doc.recordId) ?? [];
    group.push(doc); groupedDocs.set(doc.recordId, group);
  }
  for (const r of records) {
    assert(agencies.some((a) => a.agencyId === r.agencyId));
    assert.equal(r.synthetic, true);
    assert.equal(r.contact.delivery, 'disabled');
    assert(r.contact.email.endsWith('@example.invalid'));
    assert.equal(r.filing.transmitEnabled, false);
    assert.equal(r.filing.officialAcceptance, false);
    assert.equal(r.filing.externalReceipt, null);
    assert.equal(r.privacy.crossProgramSharingAuthorized, false);
    for (const amount of [r.income.reportedMonthlyCents, r.income.verifiedMonthlyCents]) {
      assert(amount === null || (Number.isSafeInteger(amount) && amount >= 0), 'Invalid cents');
    }
    assert.equal(r.policy.determination, null);
    assert.equal(r.policy.refundCents, null);
    r.members.forEach((m) => assert.equal(m.taxpayerIdentifier, null));
  }
  for (const c of checks) {
    const r = index.get(c.recordId); assert(r);
    const docs = groupedDocs.get(r.id) ?? [], wages = docs.filter((d) => d.kind === 'W2');
    assert.equal(c.expectedWorkflow, r.expectedWorkflow);
    assert.equal(c.expectedEvidenceCount, docs.length);
    assert.equal(c.expectedW2WagesCents, wages.reduce((n, d) => n + d.facts.wagesCents, 0));
    assert.equal(c.expectedW2FederalWithholdingCents, wages.reduce((n, d) => n + d.facts.federalWithholdingCents, 0));
    assert.equal(c.expectedIncomeDifferenceCents, r.income.verifiedMonthlyCents === null ? null : r.income.verifiedMonthlyCents - r.income.reportedMonthlyCents);
    if (c.expectedBusinessNetCents !== null) assert.equal(c.expectedBusinessNetCents, r.income.businessReceiptsCents - r.income.businessExpensesCents);
  }
  unique(events.map((e) => e.id), 'filing event IDs');
  const groupedEvents = new Map();
  for (const event of events) {
    const r = index.get(event.recordId); assert(r);
    assert.equal(event.agencyId, r.agencyId); assert.equal(event.program, r.program);
    assert.equal(event.official, false); assert.equal(event.externalReceipt, null);
    const group = groupedEvents.get(event.recordId) ?? [];
    group.push(event); groupedEvents.set(event.recordId, group);
  }
  for (const r of records.filter((r) => r.tax)) {
    const ownEvents = groupedEvents.get(r.id) ?? [];
    assert(ownEvents.length > 0);
    assert.equal(new Set(ownEvents.map((e) => e.logicalSubmissionId)).size, 1);
    ownEvents.forEach((e, n) => assert.equal(e.sequence, n + 1));
    if (!r.filing.taxpayerAuthorization) assert.deepEqual(ownEvents.map((e) => e.stage), ['blocked_unsigned']);
  }
  for (const agency of agencies) {
    const scoped = records.filter((r) => r.agencyId === agency.agencyId);
    const coverage = new Set(scoped.map((r) => `${r.program}:${r.scenario}`));
    assert.equal(coverage.size, manifest.counts.scenarios);
    assert.equal(scoped.length, manifest.counts.scenarios * manifest.counts.copiesPerScenarioPerAgency);
    for (const program of new Set(records.map((r) => r.program))) {
      const db = new DatabaseSync(join(root, 'sqlite', agency.agencyId, program, 'fixtures.sqlite'), { readOnly: true });
      try {
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
        assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records').get().n, scoped.filter((r) => r.program === program).length);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records WHERE agency_id != ? OR program != ?').get(agency.agencyId, program).n, 0);
      } finally { db.close(); }
    }
  }
  assert.equal(access.length, agencies.length * 6);
  for (const a of access) {
    assert.equal(a.expected, a.name === 'same_scope' ? 'allowed' : 'denied');
    assert.equal(a.assertionType, 'security_test_specification_not_executed_request');
  }
  for (const [name, count] of Object.entries({ agencies: agencies.length, records: records.length, documents: documents.length,
    expectations: checks.length, filingEvents: events.length, accessScenarios: access.length })) assert.equal(manifest.counts[name], count);
  const roles = rows('platform/roles.jsonl'), operations = rows('platform/operations.jsonl');
  const journeys = rows('platform/application-journeys.jsonl'), localCases = rows('platform/local-program-cases.jsonl');
  const programDirectory = read('platform/program-directory-snapshot.json'), coverage = read('platform/coverage.json');
  const catalog = read('platform/program-catalog.json');
  assert.deepEqual(catalog.programs, programDirectory, 'Local fixtures must come from the unified catalog');
  assert.equal(catalog.coverage.nationalExecutableCoverageVerified, false);
  const familyIndex = new Map(catalog.families.map((f) => [f.id, f]));
  for (const listing of catalog.programs) {
    const family = familyIndex.get(listing.familyId); assert(family);
    assert(family.instanceIds.includes(listing.id));
  }
  const roleIndex = new Map(roles.map((r) => [r.id, r]));
  unique(roles.map((r) => r.id), 'role fixtures');
  unique(operations.map((r) => r.id), 'operational fixtures');
  unique(journeys.map((r) => r.recordId), 'application journeys');
  for (const role of roles) { assert.equal(role.synthetic, true); assert.equal(role.identityCredential, null); }
  for (const op of operations) {
    const actor = roleIndex.get(op.actorFixtureId), record = index.get(op.recordId);
    assert(actor && record);
    if (actor.role === 'platform_owner') assert.equal(actor.agencyId, null);
    else assert.equal(op.agencyId, actor.agencyId);
    assert.equal(op.agencyId, record.agencyId);
    assert.equal(op.program, record.program);
    assert.equal(op.officialAction, false);
    assert.equal(op.contact.realSendEnabled, false);
    assert.equal(op.contact.recipient, null);
    if (op.simulatedDelivery) {
      assert.equal(op.simulatedDelivery.realDeliveryEnabled, false);
      assert.equal(op.simulatedDelivery.financialAccount, null);
      assert.equal(op.simulatedDelivery.expectedUniqueDeliveries, 1);
      assert.equal(op.simulatedDelivery.source, 'ARTIFICIAL_TEST_AWARD_NOT_LEGAL_ENTITLEMENT');
    }
  }
  for (const journey of journeys) {
    const record = index.get(journey.recordId); assert(record);
    assert.equal(journey.agencyId, record.agencyId); assert.equal(journey.program, record.program);
    assert.equal(journey.applicationDataSent, false);
    assert.equal(journey.fullAuthorityApplicationComplete, false);
    assert.equal(journey.officialReceipt, null);
    journey.stages.forEach((stage, n) => assert.equal(stage.order, n + 1));
  }
  assert.equal(journeys.length, records.length);
  for (const local of localCases) {
    const program = programDirectory.find((p) => p.id === local.programDirectoryId); assert(program);
    assert.equal(local.stateCode, 'PA');
    assert.equal(local.agencyId, 'synthetic-alt', 'Do not replicate local programs into unrelated jurisdictions');
    assert.equal(local.authority, program.authority);
    assert.equal(local.familyId, program.familyId);
    assert.equal(local.officialSubmission, false); assert.equal(local.transmissionEnabled, false);
    if (program.workflowStatus === 'source-review') {
      assert.equal(local.destination, null);
      assert.equal(local.expected, 'block_until_source_and_authority_verified');
    }
  }
  for (const family of ['TANF', 'LIHEAP', 'WIC', 'CHIP', 'CCDF', 'SECTION8', 'LIFELINE']) {
    assert(coverage.fixtureProgramFamilies.includes(family));
    assert(records.some((r) => r.program === family && r.benefitProgramFacts !== null));
  }
  assert.equal(coverage.nationalCoverageVerified, false);
  for (const [name, n] of Object.entries({ roleFixtures: roles.length, operationalFixtures: operations.length,
    applicationJourneys: journeys.length, localProgramCases: localCases.length, localProgramEntries: programDirectory.length })) {
    assert.equal(manifest.counts[name], n);
  }
  const boundaries = read('policy-boundaries.json');
  for (const item of boundaries.tests) {
    const applicable = item.date >= boundaries.effectiveFrom && item.date <= boundaries.effectiveThrough;
    if ('applicable' in item) assert.equal(item.applicable, applicable);
    else assert.equal(item.atOrBelowTestThreshold, item.incomeCents <= boundaries.thresholdCents);
  }
  return { status: 'passed', ...manifest.counts,
    scope: 'Data integrity, isolation layout, checksums, fixture arithmetic; NOT live authorization or legal correctness' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(JSON.stringify(verifyDataset(process.argv[2] ?? '.'), null, 2));
}
