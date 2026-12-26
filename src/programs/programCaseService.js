import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { loadPortfolioCatalog } from '../rules/portfolioCatalog.js';
import { createProgramCaseStore, exactProgramInput } from './programCaseStore.js';
import { createProgramCaseEvaluation } from './programCaseEvaluation.js';
import { createProgramCaseEvidence } from './programCaseEvidence.js';
import { createPortfolioPolicyService } from '../rules/portfolioPolicyService.js';
import { appendAudit } from '../audit/auditLog.js';
import { actorIdentifier } from '../audit/actorIdentity.js';
import { createProgramCaseLifecycle, programRequests } from './programCaseLifecycle.js';
import { createProgramCaseRenewals } from './programCaseRenewals.js';
import { createProgramNoticeAppealService } from './programNoticeAppeals.js';
import { createProgramEmergencyOrders } from './programEmergencyOrders.js';
import { createSharedPolicyService } from '../rules/shared/service.js';
import { applicationReportedFacts } from '../applications/applicationReportedFacts.js';

export function createProgramCaseService({ db, agencyId, agencyStateCode, referenceStore, environment, providerRegistry, providerSettings,
  personAuth, documentStore, clock = () => new Date(), solver, snapInterviewPolicy, partnerRules, access,
  sharedRuleRelease, medicaidRenewalRuleStore }) {
  const portfolio = loadPortfolioCatalog();
  const sharedRules = createSharedPolicyService({ db, agencyId, clock, sharedRules: sharedRuleRelease,
    requireProgram: (program, user) => access.requireProgram(program, user) });
  const catalog = {
    ...portfolio,
    get: (id) => snapInterviewPolicy && id === snapInterviewPolicy.packageValue.id ? snapInterviewPolicy.packageValue : portfolio.get(id),
  };
  const policies = createPortfolioPolicyService({ db, agencyId, agencyStateCode, referenceStore, catalog, clock, solver, providerSettings, providerRegistry, environment });
  const store = createProgramCaseStore({ db, agencyId, catalog, clock, policies, access,
    intakePackageSummary: snapInterviewPolicy?.packageSummary, providerRevision: () => providerSettings.read().revision });
  const evaluations = createProgramCaseEvaluation({ db, agencyId, store, providerSettings, providerRegistry, clock, solver });
  const caseEvidence = createProgramCaseEvidence({ db, agencyId, store, environment, clock, partnerRules });
  const emergencyOrders = createProgramEmergencyOrders({ db, agencyId, store, catalog, access });
  const lifecycle = createProgramCaseLifecycle({ db, agencyId, store, emergencyOrders });
  const noticeAppeals = createProgramNoticeAppealService({ db, agencyId, store, access, emergencyOrders });
  const renewals = createProgramCaseRenewals({
    db, agencyId, environment, store, catalog, documentStore, clock, solver, access, medicaidRenewalRuleStore, emergencyOrders,
  });
  const staffActor = actorIdentifier;
  const syntheticOnly = () => {
    if (environment !== 'synthetic') throw new AppError(409, 'program_processing_authority_required',
      'Official submission is not enabled for this agency. Configure its processing authority before sending real records.');
  };
  const requireDeterminationScope = (row) => {
    if (catalog.get(row.package_id)?.intakeOnly) throw new AppError(409, 'program_income_review_only',
      'This package supports income screening only and cannot make a program determination.');
  };
  function decide(id, body, user) {
    exactProgramInput(body, ['version', 'decision', 'note', 'manualRulesReviewed']);
    // Retain the previous API action without treating a request as a decision.
    if (body.decision === 'request_information') return lifecycle.request(id, {
      version: body.version, items: [body.note], dueOn: null, responsibleParty: 'applicant',
    }, user);
    const row = store.find(id); store.checkVersion(row, body.version);
    requireDeterminationScope(row);
    if (programRequests(db, agencyId, id).some((item) => item.status === 'open')) {
      throw new AppError(409, 'program_information_pending', 'Review the response to the outstanding information request before making a determination.');
    }
    const packageValue = store.currentPackage(row);
    const run = evaluations.requireCurrent(row);
    const snapCalculation = packageValue.caseWorkflow === 'snap-benefit'
      ? JSON.parse(run.result_json || '{}').snapCalculation : null;
    if (packageValue.caseWorkflow === 'snap-benefit' && !snapCalculation) {
      throw new AppError(409, 'program_snap_calculation_required', 'Run and review the SNAP calculation before recording a decision.');
    }
    if (body.decision !== 'request_information' && store.evidenceFor(row).some((item) => item.status === 'pending')) {
      throw new AppError(409, 'program_pending_case_evidence', 'Review all pending case evidence before making a final decision.');
    }
    if (!['approve', 'deny', 'request_information'].includes(body.decision) || typeof body.note !== 'string'
      || body.note.trim().length < 10 || body.note.length > 1500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body.note)
      || typeof body.manualRulesReviewed !== 'boolean') throw new AppError(400, 'invalid_program_decision', 'Choose a decision and record a reason of 10–1500 characters.');
    if (body.decision !== 'request_information' && (packageValue.manualRules.length || packageValue.scopeIssue) && !body.manualRulesReviewed) {
      throw new AppError(409, 'program_manual_review_required', 'Review and acknowledge the source requirements that do not have executable assertions.');
    }
    if (body.decision === 'approve' && snapCalculation && snapCalculation.eligible !== true) {
      throw new AppError(409, 'program_snap_budget_not_met', 'The recorded SNAP calculation does not support approval. Review the calculation and other case evidence.');
    }
    const decision = { decision: body.decision, note: body.note.trim(), manualRulesReviewed: body.manualRulesReviewed,
      ...(body.decision === 'approve' && snapCalculation ? { monthlyBenefit: snapCalculation.benefit,
        ruleSetId: snapCalculation.ruleSetId } : {}),
      actor: staffActor(user), at: store.now(), runId: run.id, inputHash: run.input_hash, ruleHash: run.rule_hash };
    withTransaction(db, () => {
      store.checkVersion(store.find(id), body.version);
      evaluations.requireCurrent(store.find(id));
      db.prepare('INSERT INTO program_case_decisions(id,case_id,agency_id,decision_json,created_at) VALUES(?,?,?,?,?)')
        .run(randomUUID(), id, agencyId, JSON.stringify(decision), store.now());
      db.prepare("UPDATE program_cases SET state='decided',decision_json=?,version=version+1,updated_at=? WHERE id=? AND agency_id=?")
        .run(JSON.stringify(decision), store.now(), id, agencyId);
      store.audit(staffActor(user), 'program.human_decision_recorded', row, { ...decision, note: undefined, noteHash: evidenceHash(decision.note) });
    });
    return store.view(id);
  }
  function submit(id, body, user) {
    exactProgramInput(body, ['version', 'idempotencyKey']); syntheticOnly();
    if (typeof body.idempotencyKey !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(body.idempotencyKey)) {
      throw new AppError(400, 'invalid_idempotency_key', 'Use a unique submission request identifier.');
    }
    const row = store.find(id);
    requireDeterminationScope(row);
    const decision = row.decision_json ? JSON.parse(row.decision_json) : null;
    const packet = { schemaVersion: 'program-application-packet-v1', environment: 'synthetic', agencyId, caseId: id,
      input: store.input(row), decision };
    const packetHash = evidenceHash(packet);
    const prior = db.prepare('SELECT packet_hash FROM program_case_submissions WHERE agency_id=? AND case_id=? AND idempotency_key=?')
      .get(agencyId, id, body.idempotencyKey);
    if (prior) {
      if (prior.packet_hash !== packetHash) throw new AppError(409, 'program_submission_key_conflict', 'That request identifier belongs to a different packet.');
      return store.view(id);
    }
    store.checkVersion(row, body.version); store.currentPackage(row);
    const run = evaluations.requireCurrent(row);
    if (row.state !== 'decided' || decision?.decision !== 'approve' || decision.runId !== run.id) {
      throw new AppError(409, 'program_approved_decision_required', 'An authorized staff approval of the current packet is required before submission.');
    }
    withTransaction(db, () => {
      store.checkVersion(store.find(id), body.version);
      evaluations.requireCurrent(store.find(id));
      const submissionId = randomUUID();
      db.prepare(`INSERT INTO program_case_submissions(id,case_id,agency_id,idempotency_key,packet_hash,packet_json,receipt_id,actor,submitted_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(submissionId, id, agencyId, body.idempotencyKey, packetHash, JSON.stringify(packet),
        `SYNTHETIC-${submissionId}`, staffActor(user), store.now());
      db.prepare("UPDATE program_cases SET state='submitted',version=version+1,updated_at=? WHERE id=? AND agency_id=?").run(store.now(), id, agencyId);
      store.audit(staffActor(user), 'program.synthetic_submission_accepted', row, { submissionId, packetHash, runId: run.id,
        environment: 'synthetic', authorityReceipt: false, ruleHash: row.package_hash });
    });
    return store.view(id);
  }
  function own(id, person) {
    const row = store.find(id);
    if (row.person_id !== person.personId) throw new AppError(404, 'program_case_not_found', 'That program case is unavailable.');
    return row;
  }
  return {
    listSharedRules: sharedRules.list, readSharedRule: sharedRules.read,
    evaluateSharedRules: sharedRules.evaluate, readSharedRuleTest: sharedRules.history,
    recordMcpAction: (tool, args, user, status, code = null) => appendAudit(db, { actor: staffActor(user),
      event: `mcp.operation_${status}`, at: store.now(), details: { tool, argumentsHash: evidenceHash(args), code } }),
    policyList: policies.list, policyStage: policies.stage, policyTest: policies.test, policyActivate: policies.activate,
    bindPolicy: (id, body, user) => {
      syntheticOnly(); exactProgramInput(body, ['version', 'policyId']);
      const row = store.find(id); store.checkVersion(row, body.version);
      requireDeterminationScope(row);
      withTransaction(db, () => {
        store.checkVersion(store.find(id), body.version);
        const policy = policies.bind(row, body.policyId, staffActor(user));
        const facts = { ...JSON.parse(row.facts_json), ...policy.parameters };
        db.prepare("UPDATE program_cases SET facts_json=?,version=version+1,state='draft',decision_json=NULL,attestation_json=NULL,updated_at=? WHERE id=? AND agency_id=?")
          .run(JSON.stringify(facts), store.now(), id, agencyId);
      });
      return store.view(id);
    },
    catalog: () => ({ packages: catalog.list(), repository: catalog.manifest.repository, revision: catalog.manifest.revision, scope: catalog.manifest.inspectionScope }),
    programCodes: () => [...catalog.list().map(({ programCode }) => programCode.toUpperCase()),
      ...(snapInterviewPolicy ? [snapInterviewPolicy.packageValue.programCode.toUpperCase()] : [])],
    list: ({ policyReview = 'all', evidenceReview = 'all' } = {}) => {
      if (!['all', 'needs_review', 'replacement_available', 'coverage_lost'].includes(policyReview)) {
        throw new AppError(400, 'invalid_program_policy_review_filter', 'Choose a supported policy review filter.');
      }
      if (!['all', 'pending'].includes(evidenceReview)) {
        throw new AppError(400, 'invalid_program_evidence_review_filter', 'Choose a supported evidence review filter.');
      }
      return { cases: store.list(undefined, { policyReview, evidenceReview }).cases.map((item) => ({ ...item,
        lifecycleEvents: renewals.caseEvents(item.id).events.map(({ id, eventType, status, dueOn, updatedAt }) => ({ id, eventType, status, dueOn, updatedAt })) })) };
    },
    read: (id, user) => ({ ...store.view(id), lifecycleEvents: renewals.caseEvents(id).events,
      ...noticeAppeals.caseView(id, null, user) }),
    create: (body, user) => {
      syntheticOnly();
      const programCode = catalog.get(body?.packageId)?.programCode;
      if (programCode) access?.requireProgram(programCode, user);
      return store.create(body, staffActor(user));
    },
    fileResidentInterview: ({ program, policyDate, residentInterview, actor, personId }) => {
      syntheticOnly();
      const source = catalog.get(program.packageId);
      if (!source || !sameCode(source.programCode, program.programCode)) throw new AppError(409, 'program_intake_policy_invalid',
        'The selected program is not available for this test filing.');
      const intakePolicy = source.caseWorkflow === 'snap-benefit' ? snapInterviewPolicy.forFiling(policyDate,
        Number(residentInterview.answers.find(({ key }) => key === 'householdSize').value)) : null;
      const mappedReportedFacts = source.caseWorkflow === 'snap-benefit'
        ? {
          householdSize: Number(residentInterview.answers.find(({ key }) => key === 'householdSize').value),
          monthlyGrossIncome: Number(residentInterview.answers.find(({ key }) => key === 'grossMonthlyIncome').value),
        }
        : source.requiredFacts.some(({ name, editableByApplicant, type }) =>
          name === 'monthlyGrossIncome' && editableByApplicant && type === 'Int')
          ? { monthlyGrossIncome: Number(residentInterview.answers.find(({ key }) => key === 'grossMonthlyIncome').value) } : {};
      const initialReportedFacts = { ...mappedReportedFacts, ...applicationReportedFacts(source, residentInterview) };
      const existing = store.findResidentCase(personId, source.programCode, source.jurisdictionCode);
      if (existing) {
        const reopened = store.reopenForResidentFiling(existing.id, {
          packageValue: source, policyDate, initialReportedFacts, intakePolicy, actor, withinTransaction: true,
        });
        return {
          ...lifecycle.file(existing.id, { version: reopened.version }, { personId }, {
            withinTransaction: true, residentInterview, intakePolicy, reapplication: true,
          }),
          reused: true,
        };
      }
      const created = store.create({ packageId: program.packageId, policyDate }, actor, {
        withinTransaction: true, initialReportedFacts, intakePolicy, personId,
      });
      return {
        ...lifecycle.file(created.id, { version: created.version }, { personId: created.personId }, {
          withinTransaction: true, residentInterview, intakePolicy,
        }),
        reused: false,
      };
    },
    saveFacts: (id, body, user) => { syntheticOnly(); return store.saveFacts(id, body, staffActor(user)); },
    evaluate: (id, body, user) => { syntheticOnly(); return evaluations.evaluate(id, body, staffActor(user)); },
    decide, submit, submitPartnerEvidence: caseEvidence.submitPartner, submitResidentEvidence: caseEvidence.submitResident,
    reviewEvidence: caseEvidence.review,
    requestInformation: (id, body, user) => { syntheticOnly(); return lifecycle.request(id, body, user); },
    respondInformation: (id, requestId, body, user) => {
      syntheticOnly(); return lifecycle.respond(id, requestId, body, staffActor(user));
    },
    issueCode: (id, user) => { const row = store.find(id); return personAuth.issueCode(row.person_id, staffActor(user)); },
    applicantList: (person) => ({ cases: store.list(person.personId).cases.map((item) => {
      const noticeSummary = noticeAppeals.caseView(item.id, person).noticeSummary;
      return { ...item, noticeSummary,
        ...(noticeSummary.unreadCount ? { nextStep: 'Review the new notice in this program case.' } : {}),
        lifecycleEvents: renewals.caseEvents(item.id, person).events
          .map(({ id, eventType, status, dueOn, updatedAt }) => ({ id, eventType, status, dueOn, updatedAt })) };
    }) }),
    applicantRead: (id, person) => {
      own(id, person);
      return { ...store.view(id, { applicant: true }), lifecycleEvents: renewals.caseEvents(id, person).events,
        ...noticeAppeals.caseView(id, person) };
    },
    applicantFacts: (id, body, person) => {
      syntheticOnly(); const row = own(id, person);
      const current = JSON.parse(row.facts_json);
      const fields = store.currentPackage(row).requiredFacts;
      if (!body?.facts || fields.some((field) => !field.editableByApplicant
        && (Object.hasOwn(current, field.name) ? current[field.name] !== body.facts[field.name]
          : Object.hasOwn(body.facts, field.name)))) {
        throw new AppError(403, 'program_staff_input_required', 'Staff must provide policy parameters and verified inputs. Applicants can change only their reported program facts.');
      }
      store.saveFacts(id, body, `person:${person.personId}`, { reportedOnly: true }); return store.view(id, { applicant: true });
    },
    applicantRespondInformation: (id, requestId, body, person) => {
      syntheticOnly(); return lifecycle.respond(id, requestId, body, `person:${person.personId}`, person);
    },
    attest: (id, body, person) => { syntheticOnly(); return lifecycle.file(id, body, person); },
    listLifecycleDeadlines: renewals.listDeadlines,
    listLifecycleQueue: renewals.listQueue,
    listEmergencyOrders: emergencyOrders.list,
    previewEmergencyOrder: (body, user) => { syntheticOnly(); return emergencyOrders.preview(body, user); },
    recordEmergencyOrder: (body, user) => { syntheticOnly(); return emergencyOrders.record(body, user); },
    recordEmergencyOrderApproval: (id, body, user) => { syntheticOnly(); return emergencyOrders.recordApproval(id, body, user); },
    endEmergencyOrder: (id, body, user) => { syntheticOnly(); return emergencyOrders.end(id, body, user); },
    configureLifecycleDeadline: (body, user) => renewals.configureDeadline(body, user),
    createLifecycleEvent: (id, body, person) => { syntheticOnly(); return renewals.createEvent(id, body, person); },
    saveLifecycleEvent: (id, eventId, body, person) => { syntheticOnly(); return renewals.saveEvent(id, eventId, body, person); },
    addLifecycleEvidence: (id, eventId, file, originalName, type, person) => { syntheticOnly(); return renewals.saveEvidence(id, eventId, file, originalName, type, person); },
    submitLifecycleEvent: (id, eventId, body, person) => { syntheticOnly(); return renewals.submitEvent(id, eventId, body, person); },
    reviewLifecycleEvidence: (id, eventId, evidenceId, body, user) => { syntheticOnly(); return renewals.reviewEvidence(id, eventId, evidenceId, body, user); },
    evaluateLifecycleEvent: (id, eventId, body, user) => { syntheticOnly(); return renewals.evaluateEvent(id, eventId, body, user); },
    updateLifecycleStatus: (id, eventId, body, user) => { syntheticOnly(); return renewals.updateStatus(id, eventId, body, user); },
    readLifecycleEvidence: (id, eventId, evidenceId, person, user) => renewals.fileFor(id, eventId, evidenceId, person, user),
    expireLifecycleEvidence: renewals.expire,
    startExParteRenewal: (id, body, user) => { syntheticOnly(); return renewals.startExParteRenewal(id, body, user); },
    listExParteRenewalGroups: (id, on) => renewals.listExParteRenewalGroups(id, on),
    rerunExParteReview: (id, eventId, body, user) => { syntheticOnly(); return renewals.rerunExParteReview(id, eventId, body, user); },
    renewalReport: (filters) => renewals.renewalReport(filters),
    appealQueue: noticeAppeals.queue,
    createNotice: noticeAppeals.createNotice,
    reviseNotice: noticeAppeals.reviseNotice,
    submitNotice: noticeAppeals.submitNotice,
    reviewNotice: noticeAppeals.reviewNotice,
    recordNoticeLocalReceipt: noticeAppeals.recordLocalReceipt,
    createAppeal: noticeAppeals.createAppeal,
    reviewAppeal: noticeAppeals.reviewAppeal,
    respondToAppeal: noticeAppeals.respondToAppeal,
  };
}
