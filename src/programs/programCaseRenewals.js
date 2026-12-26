import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { actorIdentifier } from '../audit/actorIdentity.js';
import { withTransaction } from '../database/openDatabase.js';
import { detectDocumentType, MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { portfolioFactDeclarations } from '../rules/portfolioExpressions.js';
import { requireReferenceInputs } from '../rules/portfolioReferencePolicy.js';
import { validPortfolioFact } from '../rules/portfolioFactSchema.js';
import { runZ3 } from '../rules/z3Engine.js';
import { exactProgramInput } from './programCaseStore.js';
import {
  assertMedicaidExParteCase,
  buildMedicaidRenewalNoticeDraft,
  evaluateMedicaidExParteRenewal,
  listMedicaidNonMagiRenewalGroups,
  validateExParteReviewInput,
} from './medicaidExParteRenewal.js';
import { staffReviewReasons } from './staffReviewReasons.js';
import { createProgramLifecycleDeadlines } from './programLifecycleDeadlines.js';
import { buildRenewalReport } from './programRenewalReporting.js';
import { caseInputMarks } from '../rules/programReferencePolicy.js';
import { dueDateChanges } from './programEmergencyOrders.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EVENT_TYPES = new Set(['renewal', 'change_report']);
const EVENT_STATUSES = new Set(['draft', 'submitted', 'in_review', 'needs_information', 'processed', 'closed']);
const QUEUE_SORTS = new Set(['due_asc', 'due_desc', 'status']);
const EVIDENCE_TYPES = new Set(['income', 'household', 'residency', 'identity', 'expense', 'other']);
const CHANGE_CATEGORIES = new Set(['address', 'income', 'household_composition', 'employment', 'assets', 'other']);
const RETURN_ACTION = 'staff_status_needs_information';
const DEVELOPMENT_EVIDENCE_CLEANUP_MS = 7 * 24 * 60 * 60 * 1000;

function validDate(value) {
  return typeof value === 'string' && DATE_PATTERN.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

function validText(value, min, max) {
  return typeof value === 'string' && value.trim().length >= min && value.length <= max
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);
}

function fail(status, code, message) {
  throw new AppError(status, code, message);
}

function cleanFileName(value) {
  const fileName = basename(String(value ?? '').replaceAll('\\', '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return fileName.slice(0, 120) || 'evidence';
}

function applicantExParte(exParte) {
  if (!exParte) return null;
  return {
    pathway: exParte.pathway,
    effectiveOn: exParte.effectiveOn,
    reviewOutcome: exParte.reviewOutcome,
    noticeBasis: exParte.noticeBasis,
  };
}

// What a rule check tells staff to look at or keep in mind stays out of everything the applicant's page receives.
function applicantResult(result) {
  if (!result) return result;
  const { staffNotes, staffReviewReasons, ...visible } = result;
  return visible;
}

// A report keeps the case's earlier checks.
function applicantPrior(prior) {
  return !prior?.evaluations ? prior : { ...prior, evaluations: prior.evaluations.map((evaluation) =>
    ({ ...evaluation, result: applicantResult(evaluation.result) })) };
}

function applicantSnapshot(snapshot) {
  const { staffNote, submittedSnapshot, evidence, exParte, prior, ...visible } = snapshot;
  return {
    ...visible,
    ...(prior === undefined ? {} : { prior: applicantPrior(prior) }),
    ...(exParte === undefined ? {} : { exParte: applicantExParte(exParte) }),
    ...(submittedSnapshot === undefined ? {} : {
      submittedSnapshot: submittedSnapshot ? applicantSnapshot(submittedSnapshot) : null,
    }),
    ...(evidence ? { evidence: evidence.map(({ review, ...file }) => file) } : {}),
  };
}

export function createProgramCaseRenewals({ db, agencyId, environment, store, catalog, documentStore, clock, access,
  medicaidRenewalRuleStore, emergencyOrders, solver = runZ3 }) {
  const now = () => clock().toISOString();
  const actorFor = actorIdentifier;
  const findEvent = (caseId, eventId) => {
    const row = db.prepare(`SELECT * FROM program_case_lifecycle_events
      WHERE id=? AND case_id=? AND agency_id=?`).get(eventId, caseId, agencyId);
    if (!row) fail(404, 'program_lifecycle_event_not_found', 'That renewal or change report is unavailable.');
    return row;
  };
  const assertEventVersion = (row, version) => {
    if (!Number.isSafeInteger(version) || row.version !== version) {
      fail(409, 'program_lifecycle_event_changed', 'This report changed. Reload it before saving.');
    }
  };
  const ownCase = (caseId, person) => {
    const row = store.find(caseId);
    if (row.person_id !== person.personId) fail(404, 'program_case_not_found', 'That program case is unavailable.');
    return row;
  };
  const audit = (actor, event, caseRow, extra = {}) => store.audit(actor, event, caseRow, extra);
  const { applicableDeadline, listDeadlines, configureDeadline } = createProgramLifecycleDeadlines({
    db, agencyId, catalog, clock,
  });
  const loadMedicaidRenewalRules = async () => {
    if (!medicaidRenewalRuleStore || typeof medicaidRenewalRuleStore.loadRelease !== 'function') {
      fail(503, 'medicaid_renewal_rule_source_unavailable',
        'The current Medicaid renewal rules are unavailable from the platform database.');
    }
    return medicaidRenewalRuleStore.loadRelease();
  };

  function priorSnapshot(caseRow) {
    const decisions = db.prepare(`SELECT id,decision_json,created_at FROM program_case_decisions
      WHERE case_id=? AND agency_id=? ORDER BY rowid`).all(caseRow.id, agencyId)
      .map((row) => ({ id: row.id, decision: JSON.parse(row.decision_json), createdAt: row.created_at }));
    const evaluations = db.prepare(`SELECT id,input_hash,rule_hash,input_json,result_json,status,created_at,completed_at
      FROM program_case_evaluations WHERE case_id=? AND agency_id=? ORDER BY created_at,rowid`).all(caseRow.id, agencyId)
      .map((row) => ({ id: row.id, inputHash: row.input_hash, ruleHash: row.rule_hash,
        input: JSON.parse(row.input_json), ...caseInputMarks(JSON.parse(row.input_json)),
        result: row.result_json ? JSON.parse(row.result_json) : null,
        status: row.status, createdAt: row.created_at, completedAt: row.completed_at }));
    const filings = db.prepare(`SELECT id,input_hash,snapshot_json,filed_at FROM program_case_filings
      WHERE case_id=? AND agency_id=? ORDER BY rowid`).all(caseRow.id, agencyId)
      .map((row) => ({ id: row.id, inputHash: row.input_hash, snapshot: JSON.parse(row.snapshot_json), filedAt: row.filed_at }));
    return { programCode: caseRow.program_code, jurisdictionCode: caseRow.jurisdiction_code,
      packageId: caseRow.package_id, packageHash: caseRow.package_hash, policyDate: caseRow.policy_date,
      facts: JSON.parse(caseRow.facts_json), decisions, evaluations, filings };
  }

  function evidenceRows(eventId, applicant = false) {
    return db.prepare(`SELECT * FROM program_case_lifecycle_evidence
      WHERE event_id=? AND agency_id=? ORDER BY created_at,id`).all(eventId, agencyId).map((row) => ({
      id: row.id, type: row.evidence_type, name: row.original_name, contentType: row.content_type,
      sizeBytes: row.size_bytes, sha256: row.sha256, status: row.status, createdAt: row.created_at,
      expiresAt: row.expires_at,
      retention: {
        kind: row.cleanup_type,
        policyId: row.retention_policy_id,
        legalRetentionPolicy: row.cleanup_type === 'approved_policy',
      },
      ...(row.review_json && !applicant ? { review: JSON.parse(row.review_json) } : {}),
    }));
  }

  function eventSnapshot(row) {
    return { id: row.id, eventType: row.event_type, initiationMode: row.initiation_mode ?? 'resident_submitted',
      status: row.status, version: row.version,
      effectiveOn: row.effective_on, changeCategory: row.change_category, summary: row.summary, facts: JSON.parse(row.facts_json),
      exParte: row.ex_parte_json ? JSON.parse(row.ex_parte_json) : null,
      dueOn: row.due_on, deadline: row.deadline_snapshot_json ? JSON.parse(row.deadline_snapshot_json) : null,
      prior: JSON.parse(row.prior_snapshot_json), submittedSnapshot: row.submitted_snapshot_json ? JSON.parse(row.submitted_snapshot_json) : null,
      staffNote: row.staff_note, createdAt: row.created_at, updatedAt: row.updated_at };
  }

  function appendRevision(row, action, actor, correctionRequest = null) {
    const snapshot = { ...eventSnapshot(row), evidence: evidenceRows(row.id), action,
      ...(correctionRequest ? { correctionRequest } : {}) };
    db.prepare(`INSERT INTO program_case_lifecycle_revisions(id,event_id,case_id,agency_id,event_version,action,
      snapshot_json,actor,created_at) VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(randomUUID(), row.id, row.case_id, agencyId, row.version, action, JSON.stringify(snapshot), actor, now());
  }

  function listEvents(caseId, applicant = false) {
    const rows = db.prepare(`SELECT * FROM program_case_lifecycle_events
      WHERE case_id=? AND agency_id=? ORDER BY created_at DESC,id DESC`).all(caseId, agencyId);
    return rows.map((row) => eventView(row, applicant));
  }

  function listQueue({ status = 'all', sort = 'due_asc', due = 'all', dueFrom = '', dueTo = '' } = {}) {
    if (status !== 'all' && !EVENT_STATUSES.has(status)) {
      fail(400, 'invalid_program_lifecycle_queue_status', 'Choose a supported report status.');
    }
    if (!QUEUE_SORTS.has(sort)) fail(400, 'invalid_program_lifecycle_queue_sort', 'Choose a supported queue sort order.');
    if (!['all', 'missing', 'past', 'current'].includes(due)
      || (dueFrom !== '' && !validDate(dueFrom)) || (dueTo !== '' && !validDate(dueTo))
      || (dueFrom && dueTo && dueFrom > dueTo)) {
      fail(400, 'invalid_program_lifecycle_queue_date', 'Choose valid captured due-date filters and an ordered date range.');
    }
    const conditions = ['e.agency_id=?', 'c.agency_id=?'];
    const params = [agencyId, agencyId];
    const programs = access?.currentCodes();
    if (programs != null) {
      conditions.push('UPPER(c.program_code) IN (SELECT value FROM json_each(?))');
      params.push(JSON.stringify(programs));
    }
    if (status !== 'all') { conditions.push('e.status=?'); params.push(status); }
    if (due === 'missing') conditions.push('e.due_on IS NULL');
    if (due === 'past' || due === 'current') {
      conditions.push(`e.due_on ${due === 'past' ? '<' : '>='} ?`);
      params.push(now().slice(0, 10));
    }
    if (dueFrom) { conditions.push('e.due_on>=?'); params.push(dueFrom); }
    if (dueTo) { conditions.push('e.due_on<=?'); params.push(dueTo); }
    const orderBy = sort === 'status'
      ? 'e.status ASC, (e.due_on IS NULL) ASC, e.due_on ASC, e.updated_at DESC, e.id ASC'
      : `(e.due_on IS NULL) ASC,
        e.due_on ${sort === 'due_asc' ? 'ASC' : 'DESC'}, e.updated_at DESC, e.id ASC`;
    const rows = db.prepare(`SELECT e.id AS event_id,e.case_id,e.agency_id,e.event_type,e.initiation_mode,e.status,e.version,e.effective_on,
        e.change_category,e.ex_parte_json,e.due_on,e.deadline_snapshot_json,e.created_at,e.updated_at,
        c.reference,c.person_id,c.package_id,c.package_hash,c.program_code,c.jurisdiction_code,c.policy_date
      FROM program_case_lifecycle_events e
      JOIN program_cases c ON c.id=e.case_id AND c.agency_id=e.agency_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY ${orderBy}`).all(...params);
    return { asOf: now().slice(0, 10), events: rows.map((row) => {
      const exParte = row.ex_parte_json ? JSON.parse(row.ex_parte_json) : null;
      return {
        id: row.event_id, caseId: row.case_id, agencyId: row.agency_id,
        eventType: row.event_type, initiationMode: row.initiation_mode ?? 'resident_submitted',
        status: row.status, version: row.version,
        effectiveOn: row.effective_on, changeCategory: row.change_category, dueOn: row.due_on,
        dueDateChanges: dueDateChanges(db, agencyId, row.event_type, row.event_id),
        deadline: row.deadline_snapshot_json ? JSON.parse(row.deadline_snapshot_json) : null,
        ...(exParte ? { exParteSummary: {
          pathway: exParte.pathway,
          reviewOutcome: exParte.reviewOutcome,
          routingReason: exParte.routingReason,
          nextResponsibleRole: exParte.nextResponsibleRole,
          missingCount: exParte.missingInformation?.length ?? 0,
        } } : {}),
        createdAt: row.created_at, updatedAt: row.updated_at,
        case: { id: row.case_id, reference: row.reference, personId: row.person_id, packageId: row.package_id,
          packageHash: row.package_hash, programCode: row.program_code, jurisdictionCode: row.jurisdiction_code,
          policyDate: row.policy_date },
      };
    }) };
  }

  function evaluationFor(row, applicant = false) {
    const record = db.prepare(`SELECT * FROM program_case_lifecycle_evaluations
      WHERE event_id=? AND agency_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1`).get(row.id, agencyId);
    if (!record) return null;
    const caseRow = store.find(row.case_id);
    let packageCurrent = false;
    try { store.currentPackage(caseRow); packageCurrent = true; } catch { /* display the old proof, but never call it current */ }
    const result = record.result_json ? JSON.parse(record.result_json) : null;
    return { id: record.id, status: record.status, inputHash: record.input_hash, ruleHash: record.rule_hash,
      input: JSON.parse(record.input_json), result: applicant ? applicantResult(result) : result,
      errorCode: record.error_code, createdAt: record.created_at, completedAt: record.completed_at,
      ...caseInputMarks(JSON.parse(record.input_json)),
      current: record.status === 'completed'
        && packageCurrent
        && record.input_hash === evidenceHash(evaluationInput(row))
        && record.rule_hash === caseRow.package_hash };
  }

  function evaluationInput(row) {
    const caseRow = store.find(row.case_id);
    const baseFacts = JSON.parse(caseRow.facts_json);
    const proposedFacts = JSON.parse(row.facts_json);
    const facts = { ...baseFacts, ...proposedFacts };
    const datedReferenceInput = store.referenceInput(caseRow, facts, row.effective_on);
    const evidence = evidenceRows(row.id).map(({ id, status, sha256, type }) => ({ id, status, sha256, type }));
    return { eventId: row.id, eventType: row.event_type,
      programCode: caseRow.program_code, jurisdictionCode: caseRow.jurisdiction_code, policyDate: caseRow.policy_date,
      effectiveOn: row.effective_on, packageId: caseRow.package_id, packageHash: caseRow.package_hash,
      changeCategory: row.change_category, baseFactsHash: evidenceHash(baseFacts), facts, reportedChanges: proposedFacts, evidence,
      ...(datedReferenceInput ? { datedReferenceInput } : {}) };
  }

  function eventView(row, applicant = false) {
    const revisions = db.prepare(`SELECT id,event_version,action,snapshot_json,actor,created_at
      FROM program_case_lifecycle_revisions WHERE event_id=? AND case_id=? AND agency_id=? ORDER BY event_version,rowid`)
      .all(row.id, row.case_id, agencyId)
      .map((revision) => ({ id: revision.id, version: revision.event_version, action: revision.action,
        snapshot: JSON.parse(revision.snapshot_json), createdAt: revision.created_at,
        ...(!applicant ? { actor: revision.actor } : {}) }));
    const returned = row.status === 'needs_information'
      ? revisions.findLast((revision) => revision.action === RETURN_ACTION) : null;
    const snapshot = eventSnapshot(row);
    const caseRow = !applicant && snapshot.exParte ? store.find(row.case_id) : null;
    const currentDecision = caseRow?.decision_json ? JSON.parse(caseRow.decision_json) : null;
    const noticeDraftSuggestion = !applicant && snapshot.exParte
      ? buildMedicaidRenewalNoticeDraft(snapshot.exParte, currentDecision) : null;
    return { ...(applicant ? applicantSnapshot(snapshot) : snapshot),
      correctionRequest: returned?.snapshot.correctionRequest ?? null,
      dueDateChanges: dueDateChanges(db, agencyId, row.event_type, row.id),
      evidence: evidenceRows(row.id, applicant),
      revisions: applicant ? revisions.map(({ snapshot: saved, ...revision }) =>
        ({ ...revision, snapshot: applicantSnapshot(saved) })) : revisions,
      evaluation: evaluationFor(row, applicant),
      ...(noticeDraftSuggestion ? { noticeDraftSuggestion } : {}),
      ...(applicant ? {} : { createdBy: row.created_by }) };
  }

  function caseEvents(caseId, applicant = false) {
    const caseRow = store.find(caseId);
    if (applicant) ownCase(caseId, applicant);
    return { events: listEvents(caseRow.id, applicant) };
  }

  function createEvent(caseId, body, person) {
    exactProgramInput(body, ['eventType']);
    if (!EVENT_TYPES.has(body.eventType)) fail(400, 'invalid_program_lifecycle_event', 'Choose a renewal or change report for this program case.');
    const caseRow = ownCase(caseId, person);
    if (environment !== 'synthetic') fail(409, 'program_processing_authority_required', 'This development workflow accepts synthetic records only.');
    if (store.currentPackage(caseRow).caseWorkflow === 'snap-benefit') {
      fail(409, 'program_snap_lifecycle_review_required', 'SNAP renewal and change reports must use the shared SNAP calculation and review path.');
    }
    const id = randomUUID();
    const at = now();
    const deadline = applicableDeadline(caseRow, body.eventType);
    withTransaction(db, () => {
      db.prepare(`INSERT INTO program_case_lifecycle_events(id,case_id,agency_id,event_type,status,version,effective_on,
        change_category,summary,facts_json,due_on,deadline_snapshot_json,prior_snapshot_json,created_by,created_at,updated_at)
        VALUES(?,?,?,?,'draft',1,NULL,NULL,'','{}',?,?,?,?,?,?)`)
        .run(id, caseRow.id, agencyId, body.eventType, deadline?.dueOn ?? null,
          deadline ? JSON.stringify(deadline) : null, JSON.stringify(priorSnapshot(caseRow)),
          `person:${person.personId}`, at, at);
      const row = findEvent(caseRow.id, id);
      appendRevision(row, 'draft_created', `person:${person.personId}`);
      audit(`person:${person.personId}`, 'program.lifecycle_event_created', caseRow,
        { eventId: id, eventType: body.eventType, dueOn: deadline?.dueOn ?? null, deadlineRevision: deadline?.revision ?? null });
      emergencyOrders?.applyToCase(caseRow.id);
    });
    return eventView(findEvent(caseId, id), true);
  }

  function saveEvent(caseId, eventId, body, person) {
    exactProgramInput(body, ['version', 'effectiveOn', 'changeCategory', 'summary', 'facts']);
    const caseRow = ownCase(caseId, person);
    const row = findEvent(caseRow.id, eventId);
    assertEventVersion(row, body.version);
    if (!['draft', 'needs_information'].includes(row.status)) {
      fail(409, 'program_lifecycle_event_locked', 'Only a draft or a report returned for more information can be changed.');
    }
    const effectiveOn = body.effectiveOn ?? null;
    const changeCategory = body.changeCategory ?? null;
    if (effectiveOn !== null && !validDate(effectiveOn)) fail(400, 'invalid_program_lifecycle_event', 'Choose a valid effective date.');
    if (row.event_type === 'change_report' && changeCategory !== null && !CHANGE_CATEGORIES.has(changeCategory)) {
      fail(400, 'invalid_program_lifecycle_event', 'Choose a supported kind of change or leave the draft unclassified.');
    }
    if (row.event_type === 'renewal' && changeCategory !== null) fail(400, 'invalid_program_lifecycle_event', 'Renewals do not use a change category.');
    if (typeof body.summary !== 'string' || body.summary.length > 2000
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body.summary)
      || !body.facts || typeof body.facts !== 'object' || Array.isArray(body.facts)) {
      fail(400, 'invalid_program_lifecycle_event', 'Provide a short description and program-specific reported facts.');
    }
    const pkg = store.currentPackage(caseRow);
    const priorFacts = JSON.parse(row.facts_json);
    const facts = { ...priorFacts };
    const definitions = new Map(pkg.requiredFacts.map((field) => [field.name, field]));
    for (const [name, value] of Object.entries(body.facts)) {
      const definition = definitions.get(name);
      if (!definition || definition.editableByApplicant !== true || !validPortfolioFact(name, definition.type, value)) {
        fail(403, 'program_lifecycle_fact_not_applicant_editable', 'Applicants may report only fields marked editable for this program; staff must verify other inputs.');
      }
      facts[name] = value;
    }
    const actor = `person:${person.personId}`;
    withTransaction(db, () => {
      assertEventVersion(findEvent(caseId, eventId), body.version);
      db.prepare(`UPDATE program_case_lifecycle_events SET version=version+1,effective_on=?,change_category=?,summary=?,facts_json=?,updated_at=?
        WHERE id=? AND case_id=? AND agency_id=?`)
        .run(effectiveOn, changeCategory, body.summary.trim(), JSON.stringify(facts), now(), eventId, caseRow.id, agencyId);
      const updated = findEvent(caseRow.id, eventId);
      appendRevision(updated, 'applicant_draft_saved', actor);
      audit(actor, 'program.lifecycle_event_updated', caseRow, { eventId, eventType: row.event_type,
        version: updated.version, summaryHash: evidenceHash(body.summary), factsHash: evidenceHash(facts) });
    });
    return eventView(findEvent(caseId, eventId), true);
  }

  function saveEvidence(caseId, eventId, file, originalName, evidenceType, person) {
    if (environment !== 'synthetic' || process.env.NODE_ENV === 'production') {
      fail(409, 'program_evidence_retention_policy_required',
        'Real renewal evidence uploads are disabled until every evidence type has an approved effective retention policy, cited authority, applicant consent, and verified primary-storage and backup cleanup.');
    }
    const caseRow = ownCase(caseId, person);
    const row = findEvent(caseRow.id, eventId);
    if (!['draft', 'needs_information'].includes(row.status)) fail(409, 'program_lifecycle_event_locked', 'Evidence can be added to a draft or a report returned for more information.');
    if (!EVIDENCE_TYPES.has(evidenceType)) fail(400, 'invalid_program_lifecycle_evidence', 'Choose a supported evidence category.');
    if (!Buffer.isBuffer(file) || file.length === 0) fail(400, 'empty_file', 'Choose a non-empty evidence file.');
    if (file.length > MAXIMUM_DOCUMENT_BYTES) fail(413, 'file_too_large', 'Files can be up to 10 MB.');
    const type = detectDocumentType(file);
    if (!type) fail(415, 'file_type_not_allowed', 'Add a photo (JPG or PNG) or a PDF.');
    const count = db.prepare(`SELECT COUNT(*) AS n FROM program_case_lifecycle_evidence
      WHERE event_id=? AND agency_id=? AND status!='expired'`).get(eventId, agencyId).n;
    if (count >= 10) fail(409, 'too_many_files', 'You can add up to 10 evidence files to this report.');
    const stored = documentStore.save(file, type.extension);
    const id = randomUUID();
    const at = now();
    const expiresAt = new Date(clock().getTime() + DEVELOPMENT_EVIDENCE_CLEANUP_MS).toISOString();
    const name = cleanFileName(originalName);
    const actor = `person:${person.personId}`;
    try {
      withTransaction(db, () => {
        assertEventVersion(findEvent(caseId, eventId), row.version);
        db.prepare(`INSERT INTO program_case_lifecycle_evidence(id,event_id,case_id,agency_id,evidence_type,original_name,
          content_type,size_bytes,sha256,stored_name,status,created_by,created_at,expires_at,cleanup_type,retention_policy_id)
          VALUES(?,?,?,?,?,?,?,?,?,?,'pending',?,?,?,'synthetic_fixture_operational',NULL)`)
          .run(id, eventId, caseRow.id, agencyId, evidenceType, name, type.contentType, file.length,
            stored.sha256, stored.storedName, actor, at, expiresAt);
        db.prepare(`UPDATE program_case_lifecycle_events SET version=version+1,updated_at=?
          WHERE id=? AND case_id=? AND agency_id=?`).run(at, eventId, caseRow.id, agencyId);
        const updated = findEvent(caseRow.id, eventId);
        appendRevision(updated, 'evidence_added', actor);
        audit(actor, 'program.synthetic_fixture_evidence_added', caseRow, {
          eventId, evidenceId: id, evidenceType, sha256: stored.sha256, sizeBytes: file.length,
          cleanupType: 'synthetic_fixture_operational', cleanupLifetimeMs: DEVELOPMENT_EVIDENCE_CLEANUP_MS,
          cleanupExpiresAt: expiresAt, retentionPolicyId: null, legalRetentionPolicy: false,
        });
      });
    } catch (error) {
      documentStore.delete(stored.storedName);
      throw error;
    }
    return eventView(findEvent(caseId, eventId), true);
  }

  function submitEvent(caseId, eventId, body, person) {
    exactProgramInput(body, ['version']);
    const caseRow = ownCase(caseId, person);
    const row = findEvent(caseRow.id, eventId);
    assertEventVersion(row, body.version);
    if (!['draft', 'needs_information'].includes(row.status)) fail(409, 'program_lifecycle_event_locked', 'Only a draft or a report returned for more information can be submitted.');
    if (row.event_type === 'change_report' && !row.effective_on) fail(400, 'invalid_program_lifecycle_event', 'Add the date the reported change took effect before submitting.');
    if (row.event_type === 'renewal' && !row.effective_on && catalog.get(caseRow.package_id)?.referenceWorkflow) {
      fail(400, 'invalid_program_lifecycle_event', 'Add the date the renewal takes effect so staff can use the right rules.');
    }
    if (row.event_type === 'change_report' && !CHANGE_CATEGORIES.has(row.change_category)) {
      fail(400, 'invalid_program_lifecycle_event', 'Choose the kind of change before submitting.');
    }
    const evidence = evidenceRows(row.id);
    const actor = `person:${person.personId}`;
    withTransaction(db, () => {
      assertEventVersion(findEvent(caseId, eventId), body.version);
      const snapshot = { ...eventSnapshot(row), evidence: evidence.map(({ id, type, name, contentType, sizeBytes, sha256, createdAt }) =>
        ({ id, type, name, contentType, sizeBytes, sha256, createdAt })) };
      db.prepare(`UPDATE program_case_lifecycle_events SET status='submitted',version=version+1,
        submitted_snapshot_json=?,updated_at=? WHERE id=? AND case_id=? AND agency_id=?`)
        .run(JSON.stringify(snapshot), now(), eventId, caseRow.id, agencyId);
      const updated = findEvent(caseRow.id, eventId);
      appendRevision(updated, 'submitted_for_staff_review', actor);
      audit(actor, 'program.lifecycle_event_submitted', caseRow, { eventId, eventType: row.event_type,
        version: updated.version, evidenceCount: evidence.length, snapshotHash: evidenceHash(snapshot), authorityTransmission: false });
    });
    return eventView(findEvent(caseId, eventId), true);
  }

  function reviewEvidence(caseId, eventId, evidenceId, body, user) {
    exactProgramInput(body, ['version', 'evidenceStatus', 'note']);
    const caseRow = store.find(caseId);
    const row = findEvent(caseRow.id, eventId);
    assertEventVersion(row, body.version);
    if (!['submitted', 'in_review', 'needs_information'].includes(row.status)) fail(409, 'program_lifecycle_event_not_reviewable', 'Submit the report before reviewing its evidence.');
    if (!['accepted', 'needs_correction'].includes(body.evidenceStatus) || !validText(body.note, 5, 1000)) {
      fail(400, 'invalid_program_lifecycle_evidence_review', 'Choose an evidence status and record a short review note.');
    }
    const evidence = db.prepare(`SELECT * FROM program_case_lifecycle_evidence
      WHERE id=? AND event_id=? AND case_id=? AND agency_id=?`).get(evidenceId, eventId, caseId, agencyId);
    if (!evidence || evidence.status === 'expired') fail(404, 'program_lifecycle_evidence_not_found', 'That evidence file is unavailable.');
    const actor = actorFor(user);
    const review = { status: body.evidenceStatus, note: body.note.trim(), actor, at: now() };
    withTransaction(db, () => {
      assertEventVersion(findEvent(caseId, eventId), body.version);
      db.prepare(`UPDATE program_case_lifecycle_evidence SET status=?,review_json=?
        WHERE id=? AND event_id=? AND case_id=? AND agency_id=?`)
        .run(body.evidenceStatus, JSON.stringify(review), evidenceId, eventId, caseId, agencyId);
      db.prepare(`UPDATE program_case_lifecycle_events SET version=version+1,updated_at=?
        WHERE id=? AND case_id=? AND agency_id=?`).run(now(), eventId, caseId, agencyId);
      const updated = findEvent(caseId, eventId);
      appendRevision(updated, `evidence_${body.evidenceStatus}`, actor);
      audit(actor, 'program.lifecycle_evidence_reviewed', caseRow, { eventId, evidenceId,
        evidenceStatus: body.evidenceStatus, noteHash: evidenceHash(review.note) });
    });
    return eventView(findEvent(caseId, eventId));
  }

  async function evaluateEvent(caseId, eventId, body, user) {
    exactProgramInput(body, ['version']);
    const caseRow = store.find(caseId);
    const row = findEvent(caseRow.id, eventId);
    assertEventVersion(row, body.version);
    if (!['submitted', 'in_review'].includes(row.status)) fail(409, 'program_lifecycle_event_not_evaluable', 'Staff can evaluate a submitted report during review.');
    const pkg = store.currentPackage(caseRow);
    if (pkg.executionIssue) fail(409, 'program_execution_mapping_required', pkg.executionIssue);
    const input = evaluationInput(row);
    const facts = requireReferenceInputs(input.datedReferenceInput) ?? input.facts;
    try {
      portfolioFactDeclarations(pkg.encodings, facts);
    } catch {
      fail(400, 'invalid_program_facts', 'The current program record and reported changes do not yet contain all source-typed facts needed for a rule check.');
    }
    const id = randomUUID();
    const actor = actorFor(user);
    const createdAt = now();
    const inputHash = evidenceHash(input);
    withTransaction(db, () => {
      assertEventVersion(findEvent(caseId, eventId), body.version);
      db.prepare(`INSERT INTO program_case_lifecycle_evaluations(id,event_id,case_id,agency_id,event_version,input_hash,
        input_json,rule_hash,rule_json,status,actor,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,'started',?,?)`)
        .run(id, eventId, caseId, agencyId, row.version, inputHash, JSON.stringify(input), pkg.hash, JSON.stringify(pkg), actor, createdAt);
      audit(actor, 'program.lifecycle_evaluation_started', caseRow, { eventId, evaluationId: id, inputHash, ruleHash: pkg.hash });
    });
    try {
      const solved = await solver({ kind: 'portfolio', facts: { values: facts }, rules: { encodings: pkg.encodings } });
      store.find(caseId); // Recheck the assignment after the solver has run.
      if (solved.status !== 'sat' || solved.uniqueness !== 'unsat' || !solved.proof
        || !pkg.encodings.every((_rule, index) => [0, 1].includes(solved.model?.[`portfolio_check_${index}`]))) {
        fail(503, 'program_solver_inconclusive', 'The source-encoded check could not prove a unique result. No decision was made.');
      }
      const result = { compilerVersion: 'portfolio-smtlib-v1', solver: solved,
        ruleChecks: pkg.encodings.map((rule, index) => ({ key: rule.key, ruleId: rule.id, ruleName: rule.ruleName,
          met: solved.model[`portfolio_check_${index}`] === 1, citation: rule.statutoryCitation })),
        completeEligibilityDetermination: false, staffDeterminationRequired: true,
        ...staffReviewReasons(pkg, caseRow.jurisdiction_code, row.effective_on, row.event_type),
        explanation: 'This is a source-encoded review aid for the reported event, not a benefit eligibility decision.' };
      const current = findEvent(caseId, eventId);
      assertEventVersion(current, row.version);
      if (evidenceHash(evaluationInput(current)) !== inputHash) fail(409, 'program_lifecycle_evidence_changed', 'The report or its evidence changed during review. Run the check again.');
      store.currentPackage(caseRow);
      withTransaction(db, () => {
        db.prepare(`UPDATE program_case_lifecycle_evaluations SET status='completed',result_json=?,completed_at=?
          WHERE id=? AND agency_id=?`).run(JSON.stringify(result), now(), id, agencyId);
        audit(actor, 'program.lifecycle_evaluation_completed', caseRow, { eventId, evaluationId: id,
          inputHash, ruleHash: pkg.hash, resultHash: evidenceHash(result), finalDecision: 'human-required' });
      });
    } catch (error) {
      const safeCodes = new Set(['program_solver_inconclusive', 'solver_timeout', 'solver_busy', 'solver_unavailable',
        'program_lifecycle_event_changed', 'program_lifecycle_evidence_changed', 'program_policy_changed']);
      const code = safeCodes.has(error.code) ? error.code : 'program_lifecycle_evaluation_failed';
      withTransaction(db, () => {
        db.prepare(`UPDATE program_case_lifecycle_evaluations SET status='failed',error_code=?,completed_at=?
          WHERE id=? AND agency_id=?`).run(code, now(), id, agencyId);
        audit(actor, 'program.lifecycle_evaluation_failed', caseRow, { eventId, evaluationId: id, inputHash, errorCode: code });
      });
      if (error instanceof AppError) throw error;
      throw new AppError(503, code, 'The program-specific check could not finish. Its failed attempt was retained; no decision was made.');
    }
    return eventView(findEvent(caseId, eventId));
  }

  function updateStatus(caseId, eventId, body, user) {
    exactProgramInput(body, ['version', 'status', 'note', 'residentInstructions']);
    if (!EVENT_STATUSES.has(body.status) || body.status === 'draft' || body.status === 'submitted'
      || !validText(body.note, 10, 1500)) fail(400, 'invalid_program_lifecycle_status', 'Choose a staff review status and record a short note.');
    const isReturn = body.status === 'needs_information';
    if (isReturn ? !validText(body.residentInstructions, 10, 1000) : Object.hasOwn(body, 'residentInstructions')) {
      fail(400, 'invalid_program_lifecycle_correction_request',
        'Give the resident specific instructions when returning a report for more information.');
    }
    const caseRow = store.find(caseId);
    const row = findEvent(caseId, eventId);
    assertEventVersion(row, body.version);
    const allowed = {
      submitted: new Set(['in_review', 'needs_information', 'closed']),
      in_review: new Set(['needs_information', 'processed', 'closed']),
      needs_information: new Set(['in_review', 'closed']),
      processed: new Set(['needs_information', 'closed']),
      closed: new Set(),
      draft: new Set(),
    };
    if (!allowed[row.status]?.has(body.status)) fail(409, 'invalid_program_lifecycle_transition', 'That status change is not available from the report’s current status.');
    if (body.status === 'processed') {
      const evaluation = evaluationFor(row);
      if (!evaluation?.current) fail(409, 'program_lifecycle_evaluation_required', 'Run a fresh check on the current reported facts before marking staff processing complete.');
      if (evidenceRows(row.id).some((evidence) => evidence.status === 'pending' || evidence.status === 'needs_correction')) {
        fail(409, 'program_lifecycle_evidence_pending', 'Review every submitted evidence file before marking staff processing complete.');
      }
    }
    const actor = actorFor(user);
    const at = now();
    const correctionRequest = isReturn ? { instructions: body.residentInstructions.trim(), requestedAt: at } : null;
    withTransaction(db, () => {
      assertEventVersion(findEvent(caseId, eventId), body.version);
      db.prepare(`UPDATE program_case_lifecycle_events SET status=?,staff_note=?,version=version+1,updated_at=?
        WHERE id=? AND case_id=? AND agency_id=?`).run(body.status, body.note.trim(), at, eventId, caseId, agencyId);
      const updated = findEvent(caseId, eventId);
      appendRevision(updated, `staff_status_${body.status}`, actor, correctionRequest);
      audit(actor, 'program.lifecycle_status_changed', caseRow, { eventId, from: row.status, to: body.status,
        noteHash: evidenceHash(body.note), isEligibilityDecision: false,
        ...(correctionRequest ? { correctionRequestHash: evidenceHash(correctionRequest) } : {}) });
    });
    return eventView(findEvent(caseId, eventId));
  }

  function fileFor(caseId, eventId, evidenceId, person = null, user = null) {
    const caseRow = store.find(caseId);
    if (person) ownCase(caseId, person);
    findEvent(caseId, eventId);
    const row = db.prepare(`SELECT * FROM program_case_lifecycle_evidence
      WHERE id=? AND event_id=? AND case_id=? AND agency_id=? AND status!='expired' AND expires_at>?`)
      .get(evidenceId, eventId, caseId, agencyId, now());
    if (!row?.stored_name) fail(404, 'program_lifecycle_evidence_not_found', 'That evidence file is unavailable.');
    const bytes = documentStore.read(row.stored_name);
    appendAudit(db, { actor: person ? `person:${person.personId}` : `staff:${user?.id ?? 'unknown'}`,
      event: 'program.lifecycle_evidence_read', at: now(),
      details: { caseId, eventId, evidenceId, sha256: row.sha256, programCode: caseRow.program_code } });
    return { raw: bytes, contentType: row.content_type, name: row.original_name };
  }

  function expire({ onOutcome } = {}) {
    const at = now();
    const expired = db.prepare(`SELECT id,case_id,event_id,stored_name,cleanup_type,retention_policy_id,expires_at
      FROM program_case_lifecycle_evidence
      WHERE agency_id=? AND status!='expired' AND expires_at<=?`).all(agencyId, at);
    let deleted = 0;
    let failed = 0;
    for (const row of expired) {
      try {
        if (row.cleanup_type !== 'synthetic_fixture_operational' || row.retention_policy_id !== null) {
          throw new Error('Lifecycle evidence has no supported retention deletion procedure.');
        }
        const storageDeleted = row.stored_name ? documentStore.delete(row.stored_name) : false;
        if (row.stored_name && documentStore.exists(row.stored_name)) {
          throw new Error('Primary document storage still contains the expired file.');
        }
        withTransaction(db, () => {
          const result = db.prepare(`UPDATE program_case_lifecycle_evidence SET stored_name=NULL,status='expired'
            WHERE id=? AND agency_id=? AND status!='expired' AND expires_at<=?
              AND cleanup_type='synthetic_fixture_operational' AND retention_policy_id IS NULL`)
            .run(row.id, agencyId, at);
          if (!result.changes) return;
          audit('document-retention-service', 'program.lifecycle_evidence_expired', store.find(row.case_id), {
            eventId: row.event_id, evidenceId: row.id, cleanupType: row.cleanup_type,
            cleanupExpiresAt: row.expires_at, retentionPolicyId: row.retention_policy_id,
            legalRetentionPolicy: false, storageTarget: 'primary', primaryStorageVerified: true,
            primaryStorageDeleted: storageDeleted,
          });
            deleted += 1;
        });
      } catch {
          failed += 1;
        withTransaction(db, () => audit('document-retention-service', 'program.lifecycle_evidence_cleanup_failed',
          store.find(row.case_id), {
            eventId: row.event_id, evidenceId: row.id, cleanupType: row.cleanup_type,
            cleanupExpiresAt: row.expires_at, retentionPolicyId: row.retention_policy_id,
            storageTarget: 'primary', reason: 'primary_storage_deletion_unverified',
          }));
      }
    }
    onOutcome?.({ examined: expired.length, deleted, failed });
    return expired.length;
  }

  async function startExParteRenewal(caseId, body, user) {
    exactProgramInput(body, [
      'effectiveOn', 'pathway', 'coverageGroup', 'factProvenance',
      'unsupportedCriteria', 'otherBasesConsidered', 'summary',
    ]);
    if (environment !== 'synthetic') fail(409, 'program_processing_authority_required', 'This development workflow accepts synthetic records only.');
    const caseRow = store.find(caseId);
    const pkg = store.currentPackage(caseRow);
    assertMedicaidExParteCase(caseRow, pkg);
    const reviewInput = validateExParteReviewInput(body);
    const actor = actorFor(user);
    const at = now();
    const release = await loadMedicaidRenewalRules();
    const exParte = await evaluateMedicaidExParteRenewal({
      caseRow, pkg, reviewInput, actor, reviewedAt: at, release, solver,
    });
    store.find(caseId);
    const id = randomUUID();
    const deadline = applicableDeadline(caseRow, 'renewal');
    withTransaction(db, () => {
      db.prepare(`INSERT INTO program_case_lifecycle_events(id,case_id,agency_id,event_type,initiation_mode,status,version,effective_on,
        change_category,summary,facts_json,ex_parte_json,due_on,deadline_snapshot_json,prior_snapshot_json,created_by,created_at,updated_at)
        VALUES(?,?,?,'renewal','agency_ex_parte','in_review',1,?,NULL,?,'{}',?,?,?,?,?,?,?)`)
        .run(id, caseRow.id, agencyId, reviewInput.effectiveOn, reviewInput.summary, JSON.stringify(exParte),
          deadline?.dueOn ?? null, deadline ? JSON.stringify(deadline) : null, JSON.stringify(priorSnapshot(caseRow)),
          actor, at, at);
      const row = findEvent(caseRow.id, id);
      appendRevision(row, 'ex_parte_review_recorded', actor);
      audit(actor, 'program.medicaid_ex_parte_review_recorded', caseRow, {
        eventId: id,
        pathway: exParte.pathway,
        effectiveOn: exParte.effectiveOn,
        reviewOutcome: exParte.reviewOutcome,
        routingReason: exParte.routingReason,
        ruleId: exParte.ruleCheck.ruleId,
        ruleReleaseRevision: exParte.ruleCheck.release.revision,
        automaticEligibilityDecision: false,
      });
      emergencyOrders?.applyToCase(caseRow.id);
    });
    return eventView(findEvent(caseId, id));
  }

  async function listExParteRenewalGroups(caseId, on) {
    const caseRow = store.find(caseId);
    assertMedicaidExParteCase(caseRow, store.currentPackage(caseRow));
    return listMedicaidNonMagiRenewalGroups({
      jurisdiction: caseRow.jurisdiction_code,
      on,
      release: await loadMedicaidRenewalRules(),
    });
  }

  async function rerunExParteReview(caseId, eventId, body, user) {
    exactProgramInput(body, [
      'version', 'effectiveOn', 'pathway', 'coverageGroup', 'factProvenance',
      'unsupportedCriteria', 'otherBasesConsidered', 'summary',
    ]);
    if (environment !== 'synthetic') fail(409, 'program_processing_authority_required', 'This development workflow accepts synthetic records only.');
    const caseRow = store.find(caseId);
    const pkg = store.currentPackage(caseRow);
    assertMedicaidExParteCase(caseRow, pkg);
    const row = findEvent(caseRow.id, eventId);
    assertEventVersion(row, body.version);
    if (row.event_type !== 'renewal' || !['submitted', 'in_review'].includes(row.status)) {
      fail(409, 'program_lifecycle_event_not_evaluable', 'An ex parte review can be rerun only on a submitted or in-review Medicaid renewal.');
    }
    const reviewInput = validateExParteReviewInput(body);
    const actor = actorFor(user);
    const at = now();
    const release = await loadMedicaidRenewalRules();
    const exParte = await evaluateMedicaidExParteRenewal({
      caseRow, pkg, reviewInput, actor, reviewedAt: at, release, solver,
    });
    withTransaction(db, () => {
      assertEventVersion(findEvent(caseId, eventId), body.version);
      db.prepare(`UPDATE program_case_lifecycle_events SET version=version+1,effective_on=?,summary=?,ex_parte_json=?,status='in_review',updated_at=?
        WHERE id=? AND case_id=? AND agency_id=?`)
        .run(reviewInput.effectiveOn, reviewInput.summary, JSON.stringify(exParte), at, eventId, caseRow.id, agencyId);
      const updated = findEvent(caseRow.id, eventId);
      appendRevision(updated, 'ex_parte_review_updated', actor);
      audit(actor, 'program.medicaid_ex_parte_review_updated', caseRow, {
        eventId,
        version: updated.version,
        pathway: exParte.pathway,
        effectiveOn: exParte.effectiveOn,
        reviewOutcome: exParte.reviewOutcome,
        routingReason: exParte.routingReason,
        ruleId: exParte.ruleCheck.ruleId,
        ruleReleaseRevision: exParte.ruleCheck.release.revision,
        automaticEligibilityDecision: false,
      });
    });
    return eventView(findEvent(caseId, eventId));
  }

  function renewalReport(filters = {}) {
    return buildRenewalReport({ db, agencyId, access, ...filters });
  }

  return {
    listDeadlines, listQueue, configureDeadline, caseEvents, createEvent, saveEvent, saveEvidence, submitEvent,
    reviewEvidence, evaluateEvent, updateStatus, fileFor, expire,
    startExParteRenewal, listExParteRenewalGroups, rerunExParteReview, renewalReport,
  };
}
