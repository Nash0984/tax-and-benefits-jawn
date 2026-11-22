import { randomUUID } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { matches, qcReference, qcUuid, reconcileQcIssuance, validateReleasedSnapFinding } from './releasedSnapFinding.js';
import { readQcPlatformConnection } from './qcPlatformReleaseConnection.js';

const reject = (status, code, message) => { throw new AppError(status, code, message); };
const notFound = () => reject(404, 'qc_correction_not_found', 'That eligibility correction is not available to you.');
const strict = (input, fields) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).length !== fields.length || !fields.every((key) => Object.hasOwn(input, key))) {
    reject(400, 'invalid_qc_correction_action', 'Use only the fields for the selected correction action.');
  }
};
const reason = (value) => {
  if (typeof value !== 'string' || value.trim().length < 10 || value.length > 500 || /[\u0000-\u001f\u007f]/.test(value)) {
    reject(400, 'qc_correction_reason_required', 'Enter a reason between 10 and 500 characters, without personal information.');
  }
  return value.trim();
};

const loadRows = `
SELECT w.*,f.agency_id,l.case_id,f.finding_json,f.finding_hash,p.reference AS case_reference,
  supervisor.display_name AS supervisor_name,assignee.display_name AS assignee_name
FROM qc_eligibility_corrections w JOIN qc_eligibility_findings f USING (id)
JOIN qc_eligibility_case_links l USING (id)
JOIN program_cases p ON p.id=l.case_id AND p.agency_id=f.agency_id
JOIN staff_users supervisor ON supervisor.id=w.supervisor_id
LEFT JOIN staff_users assignee ON assignee.id=w.assignee_id`;

export function createQcCorrectionService({ db, agencyId, stateCode, enabled, clock = () => new Date(), programAccess,
  readRelease = readQcPlatformConnection }) {
  const active = (id) => typeof id === 'number' && Boolean(db.prepare(`SELECT 1 FROM staff_users
    WHERE id=? AND disabled_at IS NULL AND must_change_password=0 AND platform_owner_id IS NULL`).get(id));
  const supervisor = (id) => active(id) && Boolean(db.prepare('SELECT 1 FROM qc_eligibility_supervisors WHERE staff_id=?').get(id));
  const worker = (id) => active(id) && Boolean(db.prepare("SELECT 1 FROM staff_users WHERE id=? AND role='caseworker'").get(id));
  const hasProgram = (user) => programAccess ? programAccess.canAccess(user, 'SNAP') :
    Boolean(db.prepare("SELECT 1 FROM staff_program_assignments WHERE agency_id=? AND staff_id=? AND program_code='SNAP'")
      .get(agencyId, user.id));
  const available = (user) => enabled && active(user?.id) && hasProgram(user);
  const canLink = (user) => available(user) &&
    Boolean(db.prepare('SELECT 1 FROM qc_eligibility_release_operators WHERE staff_id=?').get(user.id));
  const verifySupervisor = (id) => {
    if (!supervisor(id)) reject(409, 'qc_supervisor_required', 'Choose an active staff account explicitly authorized as an eligibility supervisor.');
  };
  const audit = (actor, action, details, at) => appendAudit(db, { actor, event: `eligibility_qc.${action}`, at, details });
  const sourceFor = (source) => db.prepare(`SELECT source_agency AS sourceAgency,service_alias AS serviceAlias
    FROM qc_eligibility_sources WHERE agency_id=? AND source_system=?`).get(agencyId, source);

  function bindSource({ source, sourceAgency, serviceAlias }) {
    if (!enabled || !matches(/^[a-z][a-z0-9_]{1,59}$/, source)
      || !matches(qcReference, sourceAgency) || !matches(qcReference, serviceAlias)) {
      reject(400, 'invalid_qc_source', 'Provide a source system, source agency and approved service alias.');
    }
    return withTransaction(db, () => {
      const prior = sourceFor(source);
      if (prior?.sourceAgency === sourceAgency && prior.serviceAlias === serviceAlias) return false;
      if (prior) reject(409, 'qc_source_already_bound', 'This source is already bound. Do not change the agency represented by an existing connection.');
      db.prepare('INSERT INTO qc_eligibility_sources VALUES(?,?,?,?)').run(agencyId, source, sourceAgency, serviceAlias);
      audit('qc release operator', 'source_bound', { source, agencyId }, clock().toISOString());
      return true;
    });
  }

  function changeSupervisorGrant(staffId, granted, actorId = null) {
    return withTransaction(db, () => {
      if (granted && !active(staffId)) reject(409, 'qc_staff_inactive', 'Choose an active agency staff account.');
      if (!granted && db.prepare(`SELECT 1 FROM qc_eligibility_corrections
        WHERE supervisor_id=? AND status<>'confirmed' LIMIT 1`).get(staffId)) {
        reject(409, 'qc_supervisor_has_open_work', 'Transfer this supervisor’s open follow-ups before removing their access.');
      }
      const changed = granted ? db.prepare('INSERT OR IGNORE INTO qc_eligibility_supervisors(staff_id) VALUES(?)').run(staffId)
        : db.prepare('DELETE FROM qc_eligibility_supervisors WHERE staff_id=?').run(staffId);
      if (changed.changes) audit(actorId === null ? 'staff-admin script' : `staff:${actorId}`,
        granted ? 'supervisor_granted' : 'supervisor_revoked', { staffId }, clock().toISOString());
      return Boolean(changed.changes);
    });
  }

  function event(id, caseId, version, action, actorId, at, details) {
    db.prepare(`INSERT INTO qc_eligibility_correction_events
      (correction_id,version,action,actor_id,at,detail_json) VALUES(?,?,?,?,?,?)`)
      .run(id, version, action, actorId, at, JSON.stringify(details));
    audit(actorId === null ? 'qc release operator' : `staff:${actorId}`, action,
      { correctionId: id, caseId, version, detailHash: evidenceHash(details) }, at);
  }

  function importFinding({ finding: receivedFinding, caseId, supervisorId, relink }, operatorId) {
    if (!enabled) reject(409, 'qc_snap_unavailable', 'SNAP QC follow-up is not available for this agency.');
    if (!canLink({ id: operatorId })) {
      reject(403, 'qc_release_operator_required', 'An agency-designated QC release operator must sign in to link a finding.');
    }
    if (operatorId === supervisorId) reject(400, 'qc_supervisor_required', 'Choose another authorized follow-up supervisor.');
    const finding = validateReleasedSnapFinding(receivedFinding);
    const findingHash = evidenceHash(finding);
    return withTransaction(db, () => {
      if (sourceFor(finding.source)?.sourceAgency !== finding.sourceAgency) {
        reject(403, 'qc_source_not_bound', 'This QC source is not approved for the selected eligibility agency.');
      }
      if (finding.source === 'qc_platform' && db.prepare('SELECT paused FROM qc_eligibility_connection_preferences WHERE agency_id=?')
        .get(agencyId)?.paused === 1) {
        reject(409, 'qc_linking_unavailable', 'New QC finding links are paused for this agency.');
      }
      const local = db.prepare(`SELECT id FROM program_cases WHERE agency_id=? AND id=?
        AND UPPER(program_code)='SNAP' AND UPPER(jurisdiction_code) IN (?, 'US')`).get(agencyId, caseId, `US-${stateCode}`);
      if (!local) reject(404, 'qc_snap_case_required', 'Select an existing SNAP case in this agency and jurisdiction.');
      const prior = db.prepare(`SELECT f.id,round,l.case_id,finding_hash,w.version,w.status,w.assignee_id,w.supervisor_id
        FROM qc_eligibility_findings f JOIN qc_eligibility_case_links l USING(id) JOIN qc_eligibility_corrections w USING(id)
        WHERE f.agency_id=? AND source_system=? AND source_agency=? AND source_case_id=? ORDER BY round DESC`)
        .all(agencyId, finding.source, finding.sourceAgency, finding.sourceCaseId);
      const same = prior.find((row) => row.round === finding.round);
      if (same && same.finding_hash !== findingHash) {
        reject(409, 'qc_frozen_finding_conflict', 'The supplied release does not match the finding already retained.');
      }
      let relinkReason;
      if (relink) {
        strict(relink, ['version', 'reason', 'reviewedLedger']);
        relinkReason = reason(relink.reason);
        if (!same || same.version !== relink.version) reject(409, 'qc_correction_changed', 'Check the current case link again before correcting it.');
        if (same.case_id === caseId) reject(409, 'qc_case_already_linked', 'Enter the reference of the correct SNAP case, not the currently linked case.');
        if (relink.reviewedLedger !== true) reject(400, 'qc_issuance_review_required', 'Check with the issuance office and reconcile any payment work before changing the link.');
      } else {
        if (prior.some((row) => row.case_id !== caseId)) {
          reject(409, 'qc_case_link_conflict', 'This QC case is linked to a different eligibility case. Check its follow-up status to correct the link.');
        }
        if (same) return { id: same.id, imported: false };
      }
      if (prior.length && !same) reject(409, 'qc_later_round_requires_review', 'A different round is already linked. Reconcile the releases before opening another payment correction for this review.');
      verifySupervisor(supervisorId);
      if (db.prepare('SELECT 1 FROM qc_eligibility_case_links WHERE agency_id=? AND case_id=? AND sample_month=?')
        .get(agencyId, caseId, finding.sampleMonth)) {
        reject(409, 'qc_case_month_already_linked', 'This case already has a payment follow-up for the sampled month. Reconcile both findings before opening another correction.');
      }
      const at = clock().toISOString();
      if (same) {
        const version = same.version + 1;
        db.prepare('UPDATE qc_eligibility_case_links SET case_id=? WHERE id=?').run(caseId, same.id);
        db.prepare(`UPDATE qc_eligibility_corrections SET supervisor_id=?,assignee_id=NULL,status='ready',
          version=?,evidence_json=NULL,updated_at=? WHERE id=?`).run(supervisorId, version, at, same.id);
        event(same.id, caseId, version, 'case_link_corrected', operatorId, at, {
          priorCaseId: same.case_id, priorStatus: same.status, priorSupervisorId: same.supervisor_id,
          priorAssigneeId: same.assignee_id, reason: relinkReason,
        });
        return { id: same.id, imported: false, relinked: true };
      }
      const id = randomUUID();
      db.prepare(`INSERT INTO qc_eligibility_findings
        (id,agency_id,case_id,source_system,source_agency,source_case_id,round,finding_json,finding_hash) VALUES(?,?,?,?,?,?,?,?,?)`)
        .run(id, agencyId, caseId, finding.source, finding.sourceAgency, finding.sourceCaseId, finding.round, JSON.stringify(finding), findingHash);
      db.prepare('INSERT INTO qc_eligibility_case_links VALUES (?,?,?,?)').run(id, agencyId, caseId, finding.sampleMonth);
      db.prepare(`INSERT INTO qc_eligibility_corrections (id,supervisor_id,status,version,updated_at)
        VALUES(?,?,'ready',1,?)`).run(id, supervisorId, at);
      event(id, caseId, 1, 'finding_linked', operatorId, at, { supervisorId, findingHash });
      return { id, imported: true };
    });
  }

  const scope = (user) => available(user) ? [agencyId, supervisor(user.id) ? user.id : null, worker(user.id) ? user.id : null] : null;
  const accessSql = 'f.agency_id=? AND (w.supervisor_id=? OR w.assignee_id=?)';
  const get = (id, user) => {
    const params = scope(user);
    const row = params && db.prepare(`${loadRows} WHERE ${accessSql} AND w.id=?`).get(...params, id);
    if (!row) notFound();
    return row;
  };
  function listRows(user, caseId) {
    const params = scope(user);
    if (!params) return [];
    const sort = "ORDER BY (w.status='confirmed'), w.updated_at DESC, w.id";
    return (caseId
      ? db.prepare(`${loadRows} WHERE ${accessSql} AND l.case_id=? ${sort}`).all(...params, caseId)
      : db.prepare(`${loadRows} WHERE ${accessSql} ${sort}`).all(...params));
  }

  function project(row, user) {
    const finding = JSON.parse(row.finding_json);
    if (evidenceHash(finding) !== row.finding_hash) reject(409, 'qc_frozen_finding_conflict', 'The saved finding did not pass its integrity check.');
    const { sourceAgency, sourceCaseId, ...caseFinding } = finding;
    return { id: row.id, caseId: row.case_id, caseReference: row.case_reference, version: row.version,
      status: row.status, updatedAt: row.updated_at, supervisor: row.supervisor_name, assignee: row.assignee_name,
      assignmentRole: row.supervisor_id === user.id ? 'supervisor' : 'worker',
      finding: caseFinding, findingHash: row.finding_hash, evidence: row.evidence_json ? JSON.parse(row.evidence_json) : null };
  }

  function read(id, user) {
    const row = get(id, user);
    const view = project(row, user);
    const history = db.prepare(`SELECT e.action,e.at,e.detail_json,s.display_name,target.display_name AS target_name
      FROM qc_eligibility_correction_events e LEFT JOIN staff_users s ON s.id=e.actor_id
      LEFT JOIN staff_users target ON target.id=CASE e.action
        WHEN 'assign' THEN json_extract(e.detail_json,'$.workerId')
        WHEN 'finding_linked' THEN json_extract(e.detail_json,'$.supervisorId')
        WHEN 'supervisor_transferred' THEN json_extract(e.detail_json,'$.to') END
      WHERE e.correction_id=? AND e.version>=COALESCE((SELECT MAX(version) FROM qc_eligibility_correction_events
        WHERE correction_id=e.correction_id AND action='case_link_corrected'),1) ORDER BY e.version`).all(id)
      .map((entry) => ({ action: entry.action, at: entry.at, actor: entry.display_name ?? 'QC release operator',
        target: entry.target_name, detail: entry.action === 'case_link_corrected' ? {} : JSON.parse(entry.detail_json) }));
    const workers = row.supervisor_id === user.id && ['ready', 'assigned', 'accepted', 'returned'].includes(row.status)
      ? db.prepare(`SELECT id,display_name AS name,username FROM staff_users WHERE role='caseworker' AND disabled_at IS NULL
        AND must_change_password=0 AND platform_owner_id IS NULL AND id<>? ORDER BY display_name,id`).all(user.id).filter(hasProgram) : [];
    return { ...view, history, workers };
  }

  async function sourceReview(id, user, linkOperator = false) {
    const row = linkOperator
      ? canLink(user) && db.prepare(`${loadRows} WHERE f.agency_id=? AND w.id=?`).get(agencyId, id)
      : get(id, user);
    if (!row) notFound();
    const finding = JSON.parse(row.finding_json);
    if (finding.source !== 'qc_platform') return null;
    const bound = sourceFor(finding.source);
    if (bound?.sourceAgency !== finding.sourceAgency) reject(409, 'qc_source_not_bound', 'The saved QC release no longer matches this agency’s connection.');
    return readRelease(bound.serviceAlias, { sourceAgency: finding.sourceAgency, sourceCaseId: finding.sourceCaseId,
      releaseId: finding.releaseId, checkReturn: true });
  }

  async function readWithSourceReview(id, user) {
    let source;
    try {
      source = await sourceReview(id, user);
    } catch (error) {
      if (![409, 503].includes(error.status)) throw error;
      source = { unavailable: true };
    }
    return { ...read(id, user), sourceReview: source };
  }

  async function advance(id, action, input, user) {
    const source = await sourceReview(id, user);
    if (source?.regionalReturnAt) reject(409, 'qc_review_returned', 'The Regional Office returned this review. Reconcile the previous follow-up with the QC and issuance offices before doing more work here.');
    withTransaction(db, () => {
      const row = get(id, user);
      if (!Number.isSafeInteger(input?.version) || input.version !== row.version) {
        reject(409, 'qc_correction_changed', 'This correction changed. Reload it before saving.');
      }
      const isSupervisor = row.supervisor_id === user.id;
      const as = (needsSupervisor, from) => {
        if (isSupervisor !== needsSupervisor) {
          reject(403, 'qc_correction_role_required', 'This action must be taken by the designated supervisor or assigned worker.');
        }
        if (!from.includes(row.status)) reject(409, 'qc_correction_state', 'This action is not available at the current stage.');
      };
      const at = clock().toISOString();
      let { assignee_id: assigneeId, evidence_json: evidence } = row;
      let status;
      let details = {};
      switch (action) {
        case 'assign':
          as(true, ['ready', 'assigned', 'accepted', 'returned']);
          strict(input, ['version', 'workerId', 'instructions']);
          if (!worker(input.workerId) || !hasProgram({ id: input.workerId }) || input.workerId === user.id) {
            reject(400, 'qc_correction_worker_required', 'Choose another active agency caseworker assigned to SNAP.');
          }
          assigneeId = input.workerId;
          details = { workerId: assigneeId, instructions: reason(input.instructions) };
          status = 'assigned';
          break;
        case 'accept':
          as(false, ['assigned']);
          strict(input, ['version']);
          status = 'accepted';
          break;
        case 'submit-evidence':
          as(false, ['accepted', 'returned']);
          strict(input, ['version', 'originalIssuedCents', 'supplementalIssuedCents', 'reference', 'reviewedIssuanceRecord']);
          details = { ...reconcileQcIssuance(project(row, user).finding, input), recordedAt: at, recordedBy: user.id };
          evidence = JSON.stringify(details);
          status = 'evidence_submitted';
          break;
        case 'return':
          as(true, ['evidence_submitted']);
          strict(input, ['version', 'reason']);
          details = { reason: reason(input.reason) };
          evidence = null;
          status = 'returned';
          break;
        case 'confirm':
          as(true, ['evidence_submitted']);
          strict(input, ['version', 'reviewedIssuanceRecord']);
          if (input.reviewedIssuanceRecord !== true) {
            reject(400, 'qc_issuance_review_required', 'Confirm that you independently checked the referenced issuance record.');
          }
          {
            const reviewed = JSON.parse(evidence);
            reconcileQcIssuance(project(row, user).finding, { ...reviewed, reviewedIssuanceRecord: true });
            const confirmation = { confirmedAt: at, confirmedBy: user.id };
            details = { ...confirmation, evidenceHash: evidenceHash(reviewed) };
            evidence = JSON.stringify({ ...reviewed, ...confirmation });
          }
          status = 'confirmed';
          break;
        default:
          notFound();
      }
      const version = row.version + 1;
      db.prepare(`UPDATE qc_eligibility_corrections SET assignee_id=?,status=?,version=?,evidence_json=?,updated_at=? WHERE id=?`)
        .run(assigneeId, status, version, evidence, at, id);
      event(id, row.case_id, version, action, user.id, at, details);
    });
    return { ...read(id, user), sourceReview: source };
  }

  function transfer(id, supervisorId) {
    if (!enabled || !qcUuid.test(id)) notFound();
    return withTransaction(db, () => {
      verifySupervisor(supervisorId);
      const row = db.prepare(`${loadRows} WHERE f.agency_id=? AND w.id=?`).get(agencyId, id);
      if (!row) notFound();
      if (row.supervisor_id === supervisorId) return false;
      if (row.status === 'confirmed' || row.assignee_id === supervisorId) {
        reject(409, 'qc_supervisor_transfer_unavailable', 'Choose a supervisor who is not the assigned worker. Confirmed corrections are kept as recorded.');
      }
      const at = clock().toISOString();
      db.prepare('UPDATE qc_eligibility_corrections SET supervisor_id=?,version=version+1,updated_at=? WHERE id=?')
        .run(supervisorId, at, id);
      event(id, row.case_id, row.version + 1, 'supervisor_transferred', null, at, { from: row.supervisor_id, to: supervisorId });
      return true;
    });
  }

  return { bindSource, sourceFor, importFinding, canLink, changeSupervisorGrant, transfer, read: readWithSourceReview, advance, sourceReview,
    list: (user) => ({ corrections: listRows(user).map((row) => project(row, user)) }),
    forCase: (id, user) => listRows(user, id).map((row) => project(row, user)),
    canOpen: (user) => available(user) && (supervisor(user.id) || (worker(user.id)
      && Boolean(db.prepare('SELECT 1 FROM qc_eligibility_corrections WHERE assignee_id=? LIMIT 1').get(user.id)))),
  };
}
