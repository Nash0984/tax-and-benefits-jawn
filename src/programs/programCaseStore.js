import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { portfolioFactDeclarations } from '../rules/portfolioExpressions.js';
import { validPortfolioFact } from '../rules/portfolioFactSchema.js';
import { programLifecycle, programRequests } from './programCaseLifecycle.js';
import { caseInputMarks, referenceMarks, validPolicyDate } from '../rules/programReferencePolicy.js';
import { includesCode, sameCode } from '../identifiers/codeIdentity.js';
import { deriveSnapIntakeParameters } from './snapInterviewPolicy.js';
import { staffReviewReasons } from './staffReviewReasons.js';
import { packageDateIssue } from '../rules/packagePeriod.js';
import { informationOnFile, recordFactHistory } from './informationOnFile.js';
import { taxCreditRefundNote } from './taxCreditRefundNote.js';
import { legalStatusDays, ruleLegalStatuses } from './ruleLegalStatus.js';

export const inputForProgramCase = (row) => ({ programCode: row.program_code, jurisdictionCode: row.jurisdiction_code,
  policyDate: row.policy_date, facts: JSON.parse(row.facts_json), packageHash: row.package_hash });
export function exactProgramInput(body, keys) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !keys.includes(key))) {
    throw new AppError(400, 'invalid_program_case', 'Use only the named fields for this action.');
  }
}

function validateResidentFilingPackage(packageValue, policyDate, intakePolicy) {
  if (packageValue.caseWorkflow === 'snap-benefit' && !intakePolicy) {
    throw new AppError(409, 'program_resident_filing_required', 'This SNAP package is bound when the resident files a signed application.');
  }
  if (!validPolicyDate(policyDate)) throw new AppError(400, 'invalid_policy_date', 'Choose a valid policy date.');
  const dateIssue = packageDateIssue(packageValue, policyDate);
  if (dateIssue) {
    throw new AppError(409, 'program_policy_not_effective', dateIssue === 'ended'
      ? 'A limit in this package ended before that date. Choose the package that covers the policy date.'
      : 'At least one encoding begins after that date. Choose an appropriate dated package.');
  }
}

function validateResidentReportedFacts(packageValue, initialReportedFacts) {
  for (const [name, value] of Object.entries(initialReportedFacts)) {
    const field = packageValue.requiredFacts.find((item) => item.name === name && item.editableByApplicant);
    if (!field || !validPortfolioFact(name, field.type, value, field)) {
      throw new AppError(400, 'invalid_program_facts', 'The reported facts do not match this program’s source fields.');
    }
  }
}

export function createProgramCaseStore({ db, agencyId, catalog, clock, providerRevision, policies, intakePackageSummary, access, onCreated = () => {} }) {
  const now = () => clock().toISOString();
  const find = (id) => {
    const row = db.prepare('SELECT * FROM program_cases WHERE id=? AND agency_id=?').get(id, agencyId);
    if (!row) throw new AppError(404, 'program_case_not_found', 'That program case is unavailable.');
    access?.checkCaseProgram(row.program_code);
    return row;
  };
  const findResidentCase = (personId, programCode, jurisdictionCode) => {
    const row = db.prepare(`SELECT id FROM program_cases
      WHERE agency_id=? AND person_id=? AND program_code=? COLLATE NOCASE AND jurisdiction_code=? COLLATE NOCASE`).get(
      agencyId, personId, programCode, jurisdictionCode);
    return row ? find(row.id) : null;
  };
  const currentPackage = (row) => {
    const packageValue = catalog.get(row.package_id);
    if (!packageValue || packageValue.hash !== row.package_hash) throw new AppError(409, 'program_policy_changed', 'The source package changed. Create a case against the current source version; the prior evidence remains retained.');
    if (!packageValue.referenceWorkflow && packageValue.caseWorkflow !== 'snap-benefit') policies.requireBinding(row);
    if (packageValue.caseWorkflow === 'snap-benefit' && !intakePolicyFor(row)) {
      throw new AppError(409, 'program_intake_policy_missing', 'The filed SNAP policy and calculation evidence could not be verified.');
    }
    return packageValue;
  };
  const checkVersion = (row, version) => {
    if (!Number.isSafeInteger(version) || row.version !== version) throw new AppError(409, 'program_case_changed', 'This case changed. Reload it before saving.');
  };
  const audit = (actor, event, row, extra = {}) => appendAudit(db, { actor, event, at: now(),
    details: { caseId: row.id, programCode: row.program_code, jurisdictionCode: row.jurisdiction_code, ...extra } });
  function evidenceFor(row) {
    return db.prepare(`SELECT e.*,p.status AS partner_status FROM program_case_evidence e
      LEFT JOIN partners p ON p.id=e.partner_id WHERE e.case_id=? AND e.agency_id=? ORDER BY e.created_at,e.id`).all(row.id, agencyId)
      .map((item) => ({ id: item.id, sourceType: item.source_type, sourceId: item.source_id, partnerId: item.partner_id,
        recordHash: item.record_hash, record: JSON.parse(item.record_json), signature: item.signature, status: item.status,
        review: item.review_json ? JSON.parse(item.review_json) : null, partnerStatus: item.partner_status ?? null,
        consentActive: item.partner_id ? Boolean(db.prepare(`SELECT 1 FROM partner_consents WHERE person_id=? AND partner_id=? AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at>?)`).get(row.person_id, item.partner_id, now())) : null }));
  }
  function intakePolicyFor(row, householdSize = JSON.parse(row.facts_json).householdSize) {
    if (catalog.get(row.package_id)?.caseWorkflow !== 'snap-benefit') return null;
    const filed = db.prepare(`SELECT snapshot_json, input_hash FROM program_case_filings
      WHERE case_id=? AND agency_id=? ORDER BY rowid DESC LIMIT 1`).get(row.id, agencyId);
    if (!filed) return null;
    const value = JSON.parse(filed.snapshot_json);
    const policy = value.intakePolicy;
    if (!policy || evidenceHash(value) !== filed.input_hash || policy.packageId !== row.package_id
      || policy.packageHash !== row.package_hash || policy.policyDate !== row.policy_date
      || !sameCode(policy.jurisdictionCode, row.jurisdiction_code) || !policy.ruleSet
      || evidenceHash(policy.ruleSet) !== policy.ruleSetHash || !includesCode(policy.ruleSet.stateCodes, row.jurisdiction_code)
      || policy.ruleSet.effective?.from > row.policy_date || policy.ruleSet.effective?.to < row.policy_date) {
      throw new AppError(409, 'program_intake_policy_invalid', 'The filed SNAP policy or calculation evidence could not be verified.');
    }
    if (!Number.isSafeInteger(householdSize) || householdSize < 1) {
      throw new AppError(409, 'program_intake_policy_invalid', 'The current case has no valid household size for its dated SNAP rules.');
    }
    if (!policy.federal?.grossMonthlyIncomeLimit || !Array.isArray(policy.jurisdiction?.grossMonthlyBySize)) {
      if (householdSize !== policy.householdSize) {
        throw new AppError(409, 'program_intake_policy_invalid',
          'The filed policy snapshot cannot recalculate a corrected household size from its preserved source tables. Refile against a complete dated source snapshot.');
      }
      return policy;
    }
    return { ...policy, householdSize, parameters: deriveSnapIntakeParameters(policy, householdSize) };
  }
  const input = (row, policyBinding = policies.binding(row), intakePolicyOverride) => {
    const responses = programRequests(db, agencyId, row.id).filter((item) => item.response)
      .map((item) => ({ requestId: item.id, responseHash: evidenceHash(item.response) }));
    const intakePolicy = intakePolicyOverride === undefined ? intakePolicyFor(row) : intakePolicyOverride;
    const value = inputForProgramCase(row);
    const datedReferenceInput = catalog.get(row.package_id)?.caseWorkflow === 'snap-benefit'
      ? null : policies.referenceInput(row, value.facts, undefined, policyBinding);
    return { ...value, policyBinding, evidence: evidenceFor(row),
      ...(intakePolicy ? { intakePolicy } : {}),
      ...(datedReferenceInput ? { datedReferenceInput } : {}),
      ...(responses.length ? { informationResponses: responses } : {}) };
  };
  function onFile(row, evidence = evidenceFor(row)) {
    return informationOnFile(db, { agencyId, row, packageValue: catalog.get(row.package_id), evidence, at: now(),
      parameters: intakePolicyFor(row)?.parameters ?? policies.binding(row).snapshot?.parameters });
  }
  function list(personId, { policyReview = 'all', evidenceReview = 'all' } = {}) {
    const staff = personId === undefined;
    const scope = JSON.stringify(access?.currentCodes() ?? null);
    const rows = staff
      ? db.prepare(`SELECT c.*,b.snapshot_json AS policy_snapshot_json,
          COALESCE(e.pending_count,0) AS pending_evidence_count
          FROM program_cases c
          LEFT JOIN program_case_policy_bindings b ON b.case_id=c.id AND b.agency_id=c.agency_id
          LEFT JOIN (
            SELECT agency_id,case_id,COUNT(*) AS pending_count
             FROM program_case_evidence WHERE status='pending'
            GROUP BY agency_id,case_id
          ) e ON e.agency_id=c.agency_id AND e.case_id=c.id
          WHERE c.agency_id=? AND (?='null' OR UPPER(c.program_code) IN (SELECT value FROM json_each(?)))
          AND (?='all' OR b.case_id IS NOT NULL)
          AND (?='all' OR COALESCE(e.pending_count,0)>0)
          ORDER BY COALESCE(e.pending_count,0) DESC,c.updated_at DESC,c.id LIMIT ?`)
        .iterate(agencyId, scope, scope, policyReview, evidenceReview, policyReview === 'all' && evidenceReview === 'all' ? 100 : -1)
      : db.prepare(`SELECT * FROM program_cases WHERE agency_id=? AND person_id=?
          ORDER BY updated_at DESC,id LIMIT 100`).iterate(agencyId, personId);
    const cases = [];
    for (const row of rows) {
      const status = staff ? policies.reviewStatus(row, row.policy_snapshot_json) : null;
      if (policyReview !== 'all' && (!status || (policyReview !== 'needs_review' && status !== policyReview))) continue;
      const lifecycle = programLifecycle(db, agencyId, row, !staff);
      cases.push({ id: row.id, reference: row.reference, programCode: row.program_code, jurisdictionCode: row.jurisdiction_code,
        state: row.state, version: row.version, updatedAt: row.updated_at,
        appealStatus: lifecycle.appealStatus, appealRequestCount: lifecycle.appealRequestCount,
        workflowState: lifecycle.workflowState, nextStep: lifecycle.nextStep,
        ...(staff ? { pendingEvidenceCount: row.pending_evidence_count } : {}),
        ...(status ? { policyReview: { status, policyDate: row.policy_date } } : {}) });
      if (cases.length === 100) break;
    }
    return { cases };
  }
  function view(id, { applicant = false } = {}) {
    const row = find(id);
    const interview = db.prepare(`SELECT json_extract(snapshot_json,'$.residentInterview') AS interview
      FROM program_case_filings WHERE case_id=? AND agency_id=?
      AND json_type(snapshot_json,'$.residentInterview')='object' ORDER BY rowid DESC LIMIT 1`).get(id, agencyId);
    const currentProviderRevision = providerRevision();
    const packageSummary = intakePackageSummary?.id === row.package_id
      ? intakePackageSummary : catalog.list().find((item) => item.id === row.package_id);
    const intakePolicy = intakePolicyFor(row);
    const policyBinding = policies.binding(row);
    const currentInputHash = applicant ? null : evidenceHash(input(row, policyBinding));
    const history = applicant ? [] : db.prepare('SELECT * FROM program_case_evaluations WHERE case_id=? AND agency_id=? ORDER BY created_at DESC,rowid DESC LIMIT 30')
      .all(id, agencyId).map((run) => ({ id: run.id, status: run.status, inputHash: run.input_hash, ruleHash: run.rule_hash,
        provider: JSON.parse(run.provider_json), ruleSnapshot: JSON.parse(run.rule_json), inputSnapshot: JSON.parse(run.input_json),
        current: run.status === 'completed' && !packageSummary?.executionIssue && run.input_hash === currentInputHash
          && run.rule_hash === row.package_hash && run.provider_revision === currentProviderRevision,
        ...caseInputMarks(JSON.parse(run.input_json)),
        ...(run.result_json ? JSON.parse(run.result_json) : {}), errorCode: run.error_code, createdAt: run.created_at, completedAt: run.completed_at }));
    const refundNote = applicant ? null : taxCreditRefundNote(row.program_code, row.policy_date);
    const submissions = db.prepare('SELECT id,packet_hash AS packetHash,receipt_id AS receiptId,submitted_at AS submittedAt FROM program_case_submissions WHERE case_id=? AND agency_id=? ORDER BY rowid DESC')
      .all(id, agencyId).map((submission) => ({ ...submission, status: 'accepted-synthetic', environment: 'synthetic', authorityReceipt: false }));
    const decisions = db.prepare('SELECT decision_json FROM program_case_decisions WHERE case_id=? AND agency_id=? ORDER BY rowid DESC')
      .all(id, agencyId).map((item) => {
        const value = JSON.parse(item.decision_json);
        return applicant ? { decision: value.decision, note: value.note, at: value.at } : value;
      });
    return { id, reference: row.reference, personId: row.person_id, programCode: row.program_code, jurisdictionCode: row.jurisdiction_code,
      state: row.state, version: row.version, policyDate: row.policy_date,
      policyBinding: { ...policyBinding, ...referenceMarks(policyBinding.snapshot, policyBinding.available) },
      ...referenceMarks(policyBinding.snapshot, policyBinding.available),
      ...(!applicant && !intakePolicy && !policyBinding.current ? { policyComparison: policies.compare(row, policyBinding) } : {}),
      facts: JSON.parse(row.facts_json), package: packageSummary,
      history, decisions, submissions, evidence: evidenceFor(row), attestation: row.attestation_json ? JSON.parse(row.attestation_json) : null,
      decision: row.decision_json ? JSON.parse(row.decision_json) : null, updatedAt: row.updated_at, environment: 'synthetic',
      ...(interview ? { residentInterview: JSON.parse(interview.interview) } : {}),
      ...(intakePolicy ? { intakePolicy } : {}),
      ...(applicant ? {} : {
        ...staffReviewReasons(catalog.get(row.package_id), row.jurisdiction_code, row.policy_date, 'application', clock()),
        legalStatuses: ruleLegalStatuses(catalog.get(row.package_id), legalStatusDays(row.policy_date, clock())),
      }),
      ...(refundNote ? { staffNotes: [refundNote] } : {}),
      ...(applicant ? {} : { informationOnFile: onFile(row) }),
      ...programLifecycle(db, agencyId, row, applicant) };
  }
  function create(body, actor, { withinTransaction = false, initialReportedFacts = {}, intakePolicy = null, personId = null } = {}) {
    exactProgramInput(body, ['packageId', 'policyDate']);
    const packageValue = catalog.get(body.packageId);
    if (!packageValue) throw new AppError(400, 'invalid_program_package', 'Choose an available source package.');
    validateResidentFilingPackage(packageValue, body.policyDate, intakePolicy);
    const id = randomUUID();
    const reference = `P-${id.slice(0, 8).toUpperCase()}`;
    const casePersonId = personId ?? `pc-${id}`;
    if (typeof casePersonId !== 'string' || !/^[A-Za-z0-9-]{3,64}$/.test(casePersonId)) {
      throw new AppError(400, 'invalid_person_id', 'Use a valid person identity for this program case.');
    }
    validateResidentReportedFacts(packageValue, initialReportedFacts);
    const insert = () => {
      db.prepare(`INSERT INTO program_cases(id,agency_id,reference,person_id,package_id,package_hash,program_code,jurisdiction_code,policy_date,created_at,updated_at,facts_json)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, agencyId, reference, casePersonId, packageValue.id, packageValue.hash,
        packageValue.programCode, packageValue.jurisdictionCode, body.policyDate, now(), now(),
        JSON.stringify({ ...initialReportedFacts, ...intakePolicy?.parameters }));
      recordFactHistory(db, { agencyId, caseId: id, after: initialReportedFacts, actor, at: now(), source: 'applicant' });
      audit(actor, 'program.case_created', find(id), { packageId: packageValue.id, packageHash: packageValue.hash,
        environment: 'synthetic', ...(intakePolicy ? { intakePolicyHash: evidenceHash(intakePolicy) } : {}) });
      const policy = packageValue.caseWorkflow === 'snap-benefit' ? null : policies.select(packageValue.id, body.policyDate);
      if (policy) {
        policies.bind(find(id), policy.id, actor);
        db.prepare('UPDATE program_cases SET facts_json=? WHERE id=? AND agency_id=?')
          .run(JSON.stringify({ ...initialReportedFacts, ...policy.parameters }), id, agencyId);
      }
      onCreated(find(id));
    };
    if (withinTransaction) insert();
    else withTransaction(db, insert);
    return view(id);
  }
  function reopenForResidentFiling(id, {
    packageValue, policyDate, initialReportedFacts = {}, intakePolicy = null, actor, withinTransaction = false,
  }) {
    if (!packageValue) throw new AppError(400, 'invalid_program_package', 'Choose an available source package.');
    validateResidentFilingPackage(packageValue, policyDate, intakePolicy);
    validateResidentReportedFacts(packageValue, initialReportedFacts);
    const row = find(id);
    if (!sameCode(row.program_code, packageValue.programCode)
      || !sameCode(row.jurisdiction_code, packageValue.jurisdictionCode)) {
      throw new AppError(409, 'program_case_scope_changed', 'The existing case does not match this program and jurisdiction.');
    }
    const selectedPolicy = packageValue.caseWorkflow === 'snap-benefit' ? null : policies.select(packageValue.id, policyDate);
    const priorIntakePolicy = intakePolicyFor(row);
    const priorBinding = policies.binding(row).snapshot;
    const previousParameters = priorIntakePolicy?.parameters ?? priorBinding?.parameters ?? {};
    const nextParameters = intakePolicy?.parameters ?? selectedPolicy?.parameters ?? {};
    const permittedFacts = new Set(packageValue.requiredFacts.map(({ name }) => name));
    const facts = Object.fromEntries(Object.entries(JSON.parse(row.facts_json))
      .filter(([name]) => permittedFacts.has(name) && !Object.hasOwn(previousParameters, name)
        && (packageValue.caseWorkflow !== 'snap-benefit'
          || packageValue.requiredFacts.find((field) => field.name === name)?.editableByApplicant === true)));
    const nextFacts = { ...facts, ...initialReportedFacts, ...nextParameters };

    const update = () => {
      checkVersion(find(id), row.version);
      db.prepare(`UPDATE program_cases SET package_id=?,package_hash=?,program_code=?,jurisdiction_code=?,
        policy_date=?,facts_json=?,state='draft',decision_json=NULL,attestation_json=NULL,
        version=version+1,updated_at=? WHERE id=? AND agency_id=? AND version=?`)
        .run(packageValue.id, packageValue.hash, packageValue.programCode, packageValue.jurisdictionCode,
          policyDate, JSON.stringify(nextFacts), now(), id, agencyId, row.version);
      recordFactHistory(db, { agencyId, caseId: id, before: JSON.parse(row.facts_json), after: initialReportedFacts,
        restated: Object.keys(initialReportedFacts), actor, at: now(), source: 'applicant' });
      const reopened = find(id);
      if (selectedPolicy) policies.bind(reopened, selectedPolicy.id, actor);
      else db.prepare('DELETE FROM program_case_policy_bindings WHERE case_id=? AND agency_id=?').run(id, agencyId);
      const current = find(id);
      audit(actor, 'program.case_reopened_for_resident_filing', current, {
        previousState: row.state, previousPackageId: row.package_id, previousPackageHash: row.package_hash,
        previousPolicyDate: row.policy_date, policyDate, previousPolicyId: priorBinding?.id ?? null,
        policyId: selectedPolicy?.id ?? null, previousFactsHash: evidenceHash(JSON.parse(row.facts_json)),
        factsHash: evidenceHash(nextFacts), priorFilingsRetained: true, priorDecisionsRetained: true,
        currentDecisionCleared: Boolean(row.decision_json), informationRequestsRetained: true,
      });
      return current;
    };
    return withinTransaction ? update() : withTransaction(db, update);
  }
  function saveFacts(id, body, actor, { reportedOnly = false } = {}) {
    exactProgramInput(body, ['version', 'facts']);
    const row = find(id); checkVersion(row, body.version);
    const packageValue = currentPackage(row);
    const filedIntakePolicy = packageValue.caseWorkflow === 'snap-benefit' ? intakePolicyFor(row) : null;
    const parameters = filedIntakePolicy?.parameters ?? policies.binding(row).snapshot?.parameters;
    if (parameters && Object.entries(parameters).some(([name, value]) => body.facts?.[name] !== value)) {
      throw new AppError(409, 'program_bound_parameter_changed', 'Policy parameters come from the bound, tested version. Stage and activate a new version rather than changing them as case facts.');
    }
    const factsToSave = { ...body.facts };
    if (filedIntakePolicy && factsToSave.householdSize !== filedIntakePolicy.householdSize) {
      Object.assign(factsToSave, intakePolicyFor(row, factsToSave.householdSize).parameters);
    }
    try {
      if (packageValue.caseWorkflow === 'snap-benefit' && !reportedOnly) {
        if (!factsToSave || typeof factsToSave !== 'object' || Array.isArray(factsToSave)
          || Object.keys(factsToSave).length !== packageValue.requiredFacts.length) throw new Error('Incomplete SNAP facts.');
        for (const [name, value] of Object.entries(factsToSave)) {
          const field = packageValue.requiredFacts.find((item) => item.name === name);
          if (!field || !validPortfolioFact(name, field.type, value, field)) throw new Error('Invalid SNAP fact.');
        }
      } else if (!reportedOnly && !packageValue.referenceWorkflow) portfolioFactDeclarations(packageValue.encodings, body.facts);
      else {
        if (!factsToSave || typeof factsToSave !== 'object' || Array.isArray(factsToSave)) throw new Error('Invalid facts.');
        if (!reportedOnly && Object.keys(factsToSave).length !== packageValue.requiredFacts.length) throw new Error('Incomplete program facts.');
        for (const [name, value] of Object.entries(factsToSave)) {
          const field = packageValue.requiredFacts.find((item) => item.name === name);
          if (!field || !validPortfolioFact(name, field.type, value, field)) throw new Error('Invalid reported fact.');
        }
      }
      if (packageValue.caseWorkflow === 'snap-benefit' && (!Number.isSafeInteger(factsToSave.monthlyGrossIncome) || factsToSave.monthlyGrossIncome < 0)) {
        throw new Error('Invalid gross income.');
      }
    } catch {
      throw new AppError(400, 'invalid_program_facts', 'Provide exactly the required fields, using their stated types and source units.');
    }
    withTransaction(db, () => {
      checkVersion(find(id), body.version);
      db.prepare("UPDATE program_cases SET facts_json=?,version=version+1,state='draft',decision_json=NULL,attestation_json=NULL,updated_at=? WHERE id=? AND agency_id=?")
        .run(JSON.stringify(factsToSave), now(), id, agencyId);
      recordFactHistory(db, { agencyId, caseId: id, before: JSON.parse(row.facts_json), after: factsToSave,
        exclude: parameters, actor, at: now() });
      audit(actor, 'program.facts_saved', row, { beforeHash: evidenceHash(JSON.parse(row.facts_json)), afterHash: evidenceHash(factsToSave),
        invalidatedDecision: Boolean(row.decision_json), retainedPriorEvaluations: true });
    });
    return view(id);
  }
  return { find, findResidentCase, currentPackage, checkVersion, audit, list, view, create, reopenForResidentFiling, saveFacts, evidenceFor, input, onFile,
    referenceInput: policies.referenceInput, now,
    hasPendingInformation: (row) => programRequests(db, agencyId, row.id).some(({ status }) => status === 'open') };
}
