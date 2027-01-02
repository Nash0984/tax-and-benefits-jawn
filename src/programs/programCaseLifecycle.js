import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { actorIdentifier } from '../audit/actorIdentity.js';
import { exactProgramInput } from './programCaseStore.js';
import { onFileRecord, requestedFacts } from './informationOnFile.js';
import { dueDateChanges } from './programEmergencyOrders.js';

const invalid = (message) => { throw new AppError(400, 'invalid_information_request', message); };
const validText = (value, min = 1, max = 1500) => typeof value === 'string'
  && value.trim().length >= min && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);

export function programRequests(db, agencyId, id, applicant = false) {
  return db.prepare(`SELECT * FROM program_case_information_requests
    WHERE agency_id=? AND case_id=? ORDER BY requested_at DESC,rowid DESC`).all(agencyId, id).map((item) => {
    const response = item.response_json ? JSON.parse(item.response_json) : null;
    return { id: item.id, items: JSON.parse(item.items_json), dueOn: item.due_on,
      dueDateChanges: dueDateChanges(db, agencyId, 'information_request', item.id),
      responsibleParty: item.responsible_party, status: item.status, requestedAt: item.requested_at,
      respondedAt: item.responded_at, response: response && (applicant
        ? { note: response.note, at: response.at } : response),
      ...(!applicant ? { actor: item.actor, onFile: item.on_file_json ? JSON.parse(item.on_file_json) : null } : {}) };
  });
}

export function programLifecycle(db, agencyId, row, applicant = false) {
  const informationRequests = programRequests(db, agencyId, row.id, applicant);
  const pending = informationRequests.filter((item) => item.status === 'open');
  const filings = db.prepare(`SELECT id,filed_at AS filedAt,input_hash AS inputHash FROM program_case_filings
    WHERE agency_id=? AND case_id=? ORDER BY rowid DESC`).all(agencyId, row.id)
    .map((item) => ({ ...item, receiptId: `FILED-${item.id}`, authorityReceipt: false }));
  const reviewRequests = db.prepare(`SELECT id,status,created_at AS createdAt,updated_at AS updatedAt
    FROM program_case_appeals WHERE agency_id=? AND case_id=? ORDER BY created_at DESC,rowid DESC`)
    .all(agencyId, row.id);
  const appealStatus = reviewRequests.length
    ? reviewRequests[0].status === 'filed_in_workspace' ? 'review_requested'
      : reviewRequests[0].status === 'information_requested' ? 'applicant_response_requested'
        : reviewRequests[0].status === 'handoff_prepared' ? 'local_handoff_prepared'
          : 'staff_review'
    : null;
  const workflowState = pending.length ? 'awaiting_information'
    : row.state === 'submitted' ? 'forwarded'
    : row.state === 'decided' ? 'determined'
    : row.state === 'provided' ? (informationRequests.some((item) => item.status === 'responded') ? 'ready_for_review' : 'filed')
    : row.state === 'evaluated' ? 'under_review'
    : 'draft';
  const waitingOn = pending[0]?.responsibleParty;
  const nextStep = applicant
    ? pending.length ? (waitingOn === 'staff' ? 'Nothing for you to do. Agency staff are getting more information.' : 'Answer what the agency asked for.')
      : workflowState === 'ready_for_review' ? 'Nothing for you to do. Agency staff are reading your answer.'
      : ['filed', 'under_review'].includes(workflowState) ? 'Nothing for you to do. Agency staff are reviewing your information.'
      : workflowState === 'determined' ? 'Read the decision below.'
      : workflowState === 'forwarded' ? 'Nothing for you to do. This is a test, so nothing went to a government agency.'
      : 'Check your information, then send it to the agency.'
    : pending.length ? `Wait for ${waitingOn === 'staff' ? 'agency staff' : 'the applicant'} to send the information that was asked for.`
      : workflowState === 'ready_for_review' ? 'Read the new answer, then check the rules again.'
      : workflowState === 'filed' ? 'Check the facts and proof, then check the rules.'
      : workflowState === 'under_review' ? 'Read the results and record a decision.'
      : workflowState === 'determined' ? 'The decision is recorded. Send a notice if the person needs one.'
      : workflowState === 'forwarded' ? 'Nothing left to do. This was a test packet, and no agency received it.'
      : 'Fill in the facts, then check the rules.';
  return { workflowState, nextStep, informationRequests, filings, appealStatus,
    appealRequestCount: reviewRequests.length };
}

export function createProgramCaseLifecycle({ db, agencyId, store, emergencyOrders }) {
  const own = (id, person) => {
    const row = store.find(id);
    if (row.person_id !== person.personId) throw new AppError(404, 'program_case_not_found', 'That program case is unavailable.');
    return row;
  };
  function request(id, body, user) {
    exactProgramInput(body, ['version', 'items', 'facts', 'dueOn', 'responsibleParty']);
    const row = store.find(id); store.checkVersion(row, body.version);
    if (!['applicant', 'staff'].includes(body.responsibleParty)) invalid('Choose who must respond.');
    if (!Array.isArray(body.items) || body.items.some((item) => !validText(item, 3, 1500))) {
      invalid('List 1–20 requested items, each 3–1,500 characters.');
    }
    const onFile = store.onFile(row);
    const asked = requestedFacts(body.facts, onFile, body.responsibleParty);
    const items = [...asked.map(({ item }) => item), ...body.items.map((item) => item.trim())];
    if (items.length < 1 || items.length > 20) invalid('List 1–20 requested items, each 3–1,500 characters.');
    const dueOn = body.dueOn ?? null;
    if (dueOn !== null && (typeof dueOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)
      || !Number.isFinite(Date.parse(dueOn)) || new Date(dueOn).toISOString().slice(0, 10) !== dueOn)) {
      invalid('Choose a valid due date or leave it blank.');
    }
    const onFileAtRequest = onFileRecord(onFile, asked);
    const requestId = randomUUID();
    withTransaction(db, () => {
      store.checkVersion(store.find(id), body.version);
      if (programRequests(db, agencyId, id).some((item) => item.status === 'open')) {
        throw new AppError(409, 'program_information_pending', 'Respond to the existing request before opening another.');
      }
      db.prepare(`INSERT INTO program_case_information_requests
        (id,case_id,agency_id,items_json,due_on,responsible_party,actor,requested_at,on_file_json) VALUES(?,?,?,?,?,?,?,?,?)`)
        .run(requestId, id, agencyId, JSON.stringify(items), dueOn,
          body.responsibleParty, actorIdentifier(user), store.now(), JSON.stringify(onFileAtRequest));
      db.prepare("UPDATE program_cases SET state='draft',decision_json=NULL,version=version+1,updated_at=? WHERE id=? AND agency_id=?")
        .run(store.now(), id, agencyId);
      store.audit(actorIdentifier(user), 'program.information_requested', row, {
        requestId, itemsHash: evidenceHash(items), dueOn, responsibleParty: body.responsibleParty,
        onFileHash: evidenceHash(onFileAtRequest), askedAgain: asked.filter(({ reason }) => reason).map(({ name, reason }) => ({ name, reason })) });
      emergencyOrders?.applyToCase(id);
    });
    return store.view(id);
  }
  function respond(id, requestId, body, actor, person) {
    exactProgramInput(body, ['version', 'note']);
    const row = person ? own(id, person) : store.find(id); store.checkVersion(row, body.version);
    if (!validText(body.note, 10)) invalid('Describe the response in 10–1,500 characters. Save changed program facts separately.');
    withTransaction(db, () => {
      store.checkVersion(store.find(id), body.version);
      const pending = programRequests(db, agencyId, id).find((item) => item.id === requestId);
      if (!pending) throw new AppError(404, 'program_request_not_found', 'That information request is unavailable.');
      if (pending.status !== 'open') throw new AppError(409, 'program_request_already_responded', 'This request already has a response.');
      if (person && pending.responsibleParty !== 'applicant') {
        throw new AppError(403, 'program_staff_response_required', 'Agency staff must respond to this request.');
      }
      const response = { note: body.note.trim(), actor, at: store.now() };
      db.prepare(`UPDATE program_case_information_requests SET status='responded',response_json=?,responded_at=?
        WHERE id=? AND case_id=? AND agency_id=?`).run(JSON.stringify(response), response.at, requestId, id, agencyId);
      db.prepare("UPDATE program_cases SET state='provided',decision_json=NULL,version=version+1,updated_at=? WHERE id=? AND agency_id=?")
        .run(store.now(), id, agencyId);
      store.audit(actor, 'program.information_response_received', row, {
        requestId, responseHash: evidenceHash(response), requiresFreshEvaluation: true });
    });
    return store.view(id, { applicant: Boolean(person) });
  }
  function file(id, body, person, {
    withinTransaction = false, residentInterview, intakePolicy, reapplication = false,
  } = {}) {
    exactProgramInput(body, ['version']);
    const row = own(id, person); store.checkVersion(row, body.version);
    if (!['draft', 'provided'].includes(row.state)) {
      throw new AppError(409, 'program_case_already_reviewed', 'Save any changed facts before filing a new revision.');
    }
    if (!reapplication && programRequests(db, agencyId, id).some((item) => item.status === 'open')) {
      throw new AppError(409, 'program_information_pending', 'Respond to the outstanding information request first.');
    }
    // Filing records what was provided; completeness and eligibility are staff
    // review concerns, not permission to lodge an application.
    const snapshot = { ...store.input(row, undefined, intakePolicy), ...(residentInterview ? { residentInterview } : {}),
      ...(intakePolicy ? { intakePolicy } : {}) };
    const inputHash = evidenceHash(snapshot);
    const insert = () => {
      store.checkVersion(store.find(id), body.version);
      const filingId = randomUUID();
      const actor = `person:${person.personId}`;
      db.prepare(`INSERT INTO program_case_filings(id,case_id,agency_id,input_hash,snapshot_json,actor,filed_at)
        VALUES(?,?,?,?,?,?,?)`).run(filingId, id, agencyId, inputHash, JSON.stringify(snapshot), actor, store.now());
      db.prepare("UPDATE program_cases SET state='provided',attestation_json=?,version=version+1,updated_at=? WHERE id=? AND agency_id=?")
        .run(JSON.stringify({ actor, at: store.now(), inputHash, programCode: row.program_code,
          consentBasis: 'owner-authorized-synthetic-development' }), store.now(), id, agencyId);
      store.audit(actor, 'program.application_filed', row, {
        filingId, inputHash, authorityReceipt: false, reapplication, priorFilingsRetained: reapplication,
      });
    };
    if (withinTransaction) insert();
    else withTransaction(db, insert);
    return store.view(id, { applicant: true });
  }
  return { request, respond, file };
}
