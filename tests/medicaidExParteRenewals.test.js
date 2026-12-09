import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

function createClock(startIso = '2026-12-08T10:00:00.000Z') {
  let current = Date.parse(startIso);
  return {
    now: () => new Date(current),
    advanceHours(hours) {
      current += Math.round(hours * 3600000);
    },
  };
}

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
  const server = await startTestServer({ clock: clock.now, multiAgency: true });
  t.after(() => server.close());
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

  // 3. Conflicting/stale facts -> focused request -> resident response -> staff reruns ex parte check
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

  // 4. Strict boundaries: SNAP case rejected, unauthorized source scope rejected, cross-agency isolated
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
  assert.equal(report.json.counts.totalRenewals, 3);
  assert.equal(report.json.counts.exParteInitiated, 3);
  assert.equal(report.json.counts.residentInitiated, 0);
  assert.equal(report.json.counts.exParteReviewReady, 2);
  assert.equal(report.json.counts.exParteRoutedToStaff, 1);
  assert.equal(report.json.counts.informationRequested, 1);
  assert.equal(report.json.counts.processed, 1);
  assert.equal(report.json.counts.unresolved, 2);
  assert.equal(report.json.counts.staffDecisionsRecorded, 1);
  assert.equal(report.json.denominators.renewalPathRate, 3);
  assert.equal(report.json.denominators.exParteOutcomeRate, 3);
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
