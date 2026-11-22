import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { readQcPlatformConnection } from './qcPlatformReleaseConnection.js';
import { matches, qcReference, qcUuid } from './releasedSnapFinding.js';

const source = 'qc_platform';
const fields = (body, names) => body && typeof body === 'object' &&
  Object.keys(body).length === names.length && names.every((key) => Object.hasOwn(body, key));
const fail = (status, code, message) => { throw new AppError(status, code, message); };

function releaseReference(value) {
  const [sourceCaseId, releaseId, ...extra] = typeof value === 'string' ? value.trim().split('.') : [];
  if (extra.length || !matches(qcUuid, sourceCaseId) || !matches(qcUuid, releaseId)) {
    fail(400, 'qc_reference_required', 'Copy the complete follow-up reference from the released QC upload file.');
  }
  return { sourceCaseId, releaseId };
}

export function createQcReleaseWorkflow({
  db, agencyId, stateCode, enabled, clock, programAccess, corrections, readRelease = readQcPlatformConnection,
}) {
  let linking = false;
  const memberIsActive = db.prepare(`SELECT 1 FROM staff_users WHERE id=?
    AND disabled_at IS NULL AND must_change_password=0 AND platform_owner_id IS NULL`);
  const agencyAdministrator = db.prepare("SELECT 1 FROM staff_users WHERE id=? AND role='admin'");
  const eligible = (user) => Boolean(user?.id && memberIsActive.get(user.id) && programAccess.canAccess(user, 'SNAP'));
  const members = () => db.prepare(`SELECT id, display_name AS displayName FROM staff_users
    WHERE platform_owner_id IS NULL ORDER BY display_name,id`).all();
  const binding = () => corrections.sourceFor(source);
  const settings = () => {
    const row = db.prepare(`SELECT display_label AS label, paused, version
      FROM qc_eligibility_connection_preferences WHERE agency_id=?`).get(agencyId);
    return { configured: Boolean(binding()), label: row?.label ?? 'State SNAP quality control',
      paused: row?.paused === 1, version: row?.version ?? 0 };
  };
  const hasOperator = (id) => Boolean(db.prepare('SELECT 1 FROM qc_eligibility_release_operators WHERE staff_id=?').get(id));
  const hasSupervisor = (id) => Boolean(db.prepare('SELECT 1 FROM qc_eligibility_supervisors WHERE staff_id=?').get(id));
  const canLink = corrections.canLink;
  const requireOperator = (user) => {
    if (!canLink(user)) fail(403, 'qc_release_operator_required', 'An agency-designated QC release operator must sign in to link a finding.');
  };
  const audit = (user, action, details) => appendAudit(db, { actor: `staff:${user.id}`,
    event: `eligibility_qc.${action}`, details, at: clock().toISOString() });
  const configured = () => {
    if (!enabled) fail(409, 'qc_snap_unavailable', 'This agency does not use SNAP QC follow-up.');
  };
  const requireAdministrator = (actor) => {
    configured();
    if (!actor?.id || !memberIsActive.get(actor.id) || !agencyAdministrator.get(actor.id)) {
      fail(403, 'qc_agency_admin_required', 'Sign in as an agency administrator to change the QC connection.');
    }
  };
  const adminView = (actor) => {
    requireAdministrator(actor);
    return { ...settings(), staff: members().map(({ id, displayName }) => ({
      id, displayName, operator: hasOperator(id), supervisor: hasSupervisor(id), eligible: eligible({ id }) && id !== actor.id,
    })).filter((member) => member.eligible || member.operator || member.supervisor) };
  };
  function saveSettings(body, actor) {
    requireAdministrator(actor);
    const label = typeof body?.label === 'string' ? body.label.trim() : '';
    if (!fields(body, ['label', 'paused', 'version']) || !/^[^\p{C}]{1,80}$/u.test(label) ||
      typeof body.paused !== 'boolean' || !Number.isSafeInteger(body.version) || body.version < 0) {
      fail(400, 'invalid_qc_connection_settings', 'Enter a connection label up to 80 characters and choose whether to allow linking.');
    }
    return withTransaction(db, () => {
      const current = settings();
      if (!current.configured) fail(409, 'qc_source_not_bound', 'Ask your agency’s systems team to set up the approved QC connection first.');
      if (body.version !== current.version) fail(409, 'qc_connection_changed', 'The connection changed. Reload its settings before saving.');
      db.prepare(`INSERT INTO qc_eligibility_connection_preferences (agency_id,display_label,paused,version)
        VALUES (?,?,?,?) ON CONFLICT(agency_id) DO UPDATE SET display_label=excluded.display_label,
        paused=excluded.paused,version=excluded.version`).run(agencyId, label, Number(body.paused), current.version + 1);
      audit(actor, 'connection_preferences_changed', { paused: body.paused, version: current.version + 1 });
      return adminView(actor);
    });
  }
  function changeAccess(body, actor) {
    requireAdministrator(actor);
    if (!fields(body, ['staffId', 'permission', 'granted']) || !Number.isSafeInteger(body.staffId) ||
      !['operator', 'supervisor'].includes(body.permission) || typeof body.granted !== 'boolean') {
      fail(400, 'invalid_qc_staff_access', 'Choose a staff member and the SNAP QC access to change.');
    }
    if (body.granted && (body.staffId === actor.id || !eligible({ id: body.staffId }))) {
      fail(400, 'qc_staff_not_eligible', 'Choose a different active staff member who is assigned to SNAP.');
    }
    if (body.permission === 'supervisor') {
      corrections.changeSupervisorGrant(body.staffId, body.granted, actor.id);
      return adminView(actor);
    }
    return withTransaction(db, () => {
      const result = body.granted ? db.prepare('INSERT OR IGNORE INTO qc_eligibility_release_operators (staff_id) VALUES (?)').run(body.staffId)
        : db.prepare('DELETE FROM qc_eligibility_release_operators WHERE staff_id=?').run(body.staffId);
      if (result.changes) audit(actor, 'staff_access_changed', body);
      return adminView(actor);
    });
  }
  const operatorView = (user) => {
    requireOperator(user);
    return { ...settings(), supervisors: members().filter(({ id }) => hasSupervisor(id) && id !== user.id && eligible({ id }))
      .map(({ id, displayName }) => ({ id, displayName })) };
  };
  function linkedStatus(reference, user) {
    requireOperator(user);
    const { sourceCaseId, releaseId } = releaseReference(reference);
    const row = db.prepare(`SELECT w.id, w.status, w.version, w.updated_at AS updatedAt, p.reference AS caseReference
      FROM qc_eligibility_findings f JOIN qc_eligibility_corrections w USING(id)
      JOIN qc_eligibility_case_links l USING(id)
      JOIN program_cases p ON p.id=l.case_id AND p.agency_id=f.agency_id
      WHERE f.agency_id=? AND f.source_system=? AND f.source_agency=? AND f.source_case_id=?
      AND json_extract(f.finding_json,'$.releaseId')=?`).get(agencyId, source, binding()?.sourceAgency ?? '', sourceCaseId, releaseId);
    return { linked: row ?? null };
  }
  async function status(reference, user) {
    const result = linkedStatus(reference, user);
    if (!result.linked) return result;
    let sourceReview;
    try {
      sourceReview = await corrections.sourceReview(result.linked.id, user, true);
    } catch (error) {
      if (![409, 503].includes(error.status)) throw error;
      sourceReview = { unavailable: true };
    }
    return { ...linkedStatus(reference, user), sourceReview };
  }
  async function link(body, user) {
    requireOperator(user);
    const current = settings();
    const approved = binding();
    if (!approved || current.paused) fail(409, 'qc_linking_unavailable', 'QC finding linking is not available. Check the connection settings with your agency administrator.');
    const expected = ['reference', 'sourceCaseNumber', 'caseReference', 'supervisorId', 'confirmedMatch'];
    if (body && Object.hasOwn(body, 'relink')) expected.push('relink');
    if (!fields(body, expected) || (expected.includes('relink') && !body.relink) ||
      !matches(qcReference, body.sourceCaseNumber) || body.sourceCaseNumber.length > 10 ||
      !matches(qcReference, body.caseReference) || !Number.isSafeInteger(body.supervisorId) || body.confirmedMatch !== true) {
      fail(400, 'invalid_qc_link', 'Enter both case numbers, choose a supervisor, and confirm the case match.');
    }
    const refs = releaseReference(body.reference);
    if (!operatorView(user).supervisors.some(({ id }) => id === body.supervisorId)) {
      fail(400, 'qc_supervisor_required', 'Choose another active staff member who is authorized to supervise QC follow-up.');
    }
    const local = db.prepare(`SELECT id FROM program_cases WHERE agency_id=? AND reference=?
      AND UPPER(program_code)='SNAP' AND UPPER(jurisdiction_code) IN (?, 'US')`).all(agencyId, body.caseReference, `US-${stateCode}`);
    if (local.length !== 1) fail(404, 'qc_snap_case_required', 'Enter the reference of one existing SNAP case in this agency.');
    if (linking) fail(409, 'qc_link_in_progress', 'A QC finding is being checked for this agency. Try again in a moment.');
    linking = true;
    try {
      const finding = await readRelease(approved.serviceAlias, { ...refs, sourceAgency: approved.sourceAgency,
        sourceCaseNumber: body.sourceCaseNumber });
      // A grant or the connection can change while the remote read is pending.
      requireOperator(user);
      if (!eligible({ id: body.supervisorId }) || !hasSupervisor(body.supervisorId) ||
        settings().version !== current.version) fail(409, 'qc_link_access_changed', 'The connection or supervisor access changed. Check your selections and try again.');
      const result = corrections.importFinding({ finding, caseId: local[0].id, supervisorId: body.supervisorId, relink: body.relink }, user.id);
      return { imported: result.imported, relinked: result.relinked === true, ...linkedStatus(body.reference, user) };
    } finally {
      linking = false;
    }
  }
  return { canLink, adminView, saveSettings, changeAccess, operatorView, status, link };
}
