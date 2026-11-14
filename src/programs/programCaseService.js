import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { loadPortfolioCatalog } from '../rules/portfolioCatalog.js';
import { portfolioFactDeclarations } from '../rules/portfolioExpressions.js';
import { createProgramCaseStore, exactProgramInput } from './programCaseStore.js';
import { createProgramCaseEvaluation } from './programCaseEvaluation.js';
import { createProgramPartnerEvidence } from './programPartnerEvidence.js';
import { createPortfolioPolicyService } from '../rules/portfolioPolicyService.js';
import { appendAudit } from '../audit/auditLog.js';

export function createProgramCaseService({ db, agencyId, environment, providerRegistry, providerSettings, personAuth, clock = () => new Date(), solver }) {
  const catalog = loadPortfolioCatalog();
  const policies = createPortfolioPolicyService({ db, agencyId, catalog, clock, solver, providerSettings, providerRegistry, environment });
  const store = createProgramCaseStore({ db, agencyId, catalog, clock, policies, providerRevision: () => providerSettings.read().revision });
  const evaluations = createProgramCaseEvaluation({ db, agencyId, store, providerSettings, providerRegistry, clock, solver });
  const partnerEvidence = createProgramPartnerEvidence({ db, agencyId, store, environment, clock });
  const staffActor = (user) => `staff:${user.id}`;
  const syntheticOnly = () => {
    if (environment !== 'synthetic') throw new AppError(409, 'program_processing_authority_required', 'Configure the agency processing authority before using this development submission adapter with real records.');
  };
  function decide(id, body, user) {
    exactProgramInput(body, ['version', 'decision', 'note', 'manualRulesReviewed']);
    const row = store.find(id); store.checkVersion(row, body.version);
    const packageValue = store.currentPackage(row);
    const run = evaluations.requireCurrent(row);
    if (body.decision !== 'request_information' && store.evidenceFor(row).some((item) => item.status === 'pending')) {
      throw new AppError(409, 'program_pending_partner_evidence', 'Review the pending partner evidence before making a final decision.');
    }
    if (!['approve', 'deny', 'request_information'].includes(body.decision) || typeof body.note !== 'string'
      || body.note.trim().length < 10 || body.note.length > 1500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body.note)
      || typeof body.manualRulesReviewed !== 'boolean') throw new AppError(400, 'invalid_program_decision', 'Choose a decision and record a reason of 10–1500 characters.');
    if (body.decision !== 'request_information' && (packageValue.manualRules.length || packageValue.scopeIssue) && !body.manualRulesReviewed) {
      throw new AppError(409, 'program_manual_review_required', 'Review and acknowledge the source requirements that do not have executable assertions.');
    }
    const decision = { decision: body.decision, note: body.note.trim(), manualRulesReviewed: body.manualRulesReviewed,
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
  function attest(id, body, person) {
    exactProgramInput(body, ['version']); const row = own(id, person); store.checkVersion(row, body.version);
    if (!['draft', 'provided'].includes(row.state)) throw new AppError(409, 'program_case_already_reviewed', 'This information is already in staff review. Save changed facts before providing a new revision.');
    try { portfolioFactDeclarations(store.currentPackage(row).encodings, JSON.parse(row.facts_json)); } catch {
      throw new AppError(400, 'invalid_program_facts', 'Complete the required facts first.');
    }
    withTransaction(db, () => {
      db.prepare("UPDATE program_cases SET state='provided',attestation_json=?,version=version+1,updated_at=? WHERE id=? AND agency_id=?")
        .run(JSON.stringify({ actor: `person:${person.personId}`, at: store.now(), inputHash: evidenceHash(store.input(row)),
          consentBasis: 'owner-authorized-synthetic-development', programCode: row.program_code }), store.now(), id, agencyId);
      store.audit(`person:${person.personId}`, 'program.applicant_information_provided', row, { inputHash: evidenceHash(store.input(row)) });
    });
    return store.view(id, { applicant: true });
  }
  return {
    recordMcpAction: (tool, args, user, status, code = null) => appendAudit(db, { actor: staffActor(user),
      event: `mcp.operation_${status}`, at: store.now(), details: { tool, argumentsHash: evidenceHash(args), code } }),
    policyList: policies.list, policyStage: policies.stage, policyTest: policies.test, policyActivate: policies.activate,
    bindPolicy: (id, body, user) => {
      syntheticOnly(); exactProgramInput(body, ['version', 'policyId']);
      const row = store.find(id); store.checkVersion(row, body.version);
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
    list: () => store.list(), read: (id) => store.view(id),
    create: (body, user) => { syntheticOnly(); return store.create(body, staffActor(user)); },
    saveFacts: (id, body, user) => { syntheticOnly(); return store.saveFacts(id, body, staffActor(user)); },
    evaluate: (id, body, user) => { syntheticOnly(); return evaluations.evaluate(id, body, staffActor(user)); },
    decide, submit, submitPartnerEvidence: partnerEvidence.submit, reviewPartnerEvidence: partnerEvidence.review,
    issueCode: (id, user) => { const row = store.find(id); return personAuth.issueCode(row.person_id, staffActor(user)); },
    applicantList: (person) => store.list(person.personId),
    applicantRead: (id, person) => { own(id, person); return store.view(id, { applicant: true }); },
    applicantFacts: (id, body, person) => {
      syntheticOnly(); const row = own(id, person);
      const current = JSON.parse(row.facts_json);
      const fields = store.currentPackage(row).requiredFacts;
      if (!body?.facts || fields.some((field) => !field.editableByApplicant
        && (!Object.hasOwn(current, field.name) || current[field.name] !== body.facts[field.name]))) {
        throw new AppError(403, 'program_staff_input_required', 'Staff must provide policy parameters and verified inputs. Applicants can change only their reported program facts.');
      }
      store.saveFacts(id, body, `person:${person.personId}`); return store.view(id, { applicant: true });
    },
    attest,
  };
}
