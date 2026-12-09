import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { actorIdentifier } from '../audit/actorIdentity.js';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { exactProgramInput } from './programCaseStore.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EVENT_TYPES = new Set(['renewal', 'change_report']);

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

export function deadlineView(row) {
  return {
    id: row.id,
    packageId: row.package_id,
    eventType: row.event_type,
    revision: row.revision,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    dueOn: row.due_on,
    citation: row.citation,
    sourceUrl: row.source_url,
    sourceExcerpt: row.source_excerpt,
    createdAt: row.created_at,
  };
}

export function createProgramLifecycleDeadlines({ db, agencyId, catalog, clock }) {
  const now = () => clock().toISOString();

  function applicableDeadline(caseRow, eventType) {
    const row = db.prepare(`SELECT * FROM program_lifecycle_deadlines
      WHERE agency_id=? AND package_id=? AND event_type=? AND effective_from<=?
        AND (effective_to IS NULL OR effective_to>=?)
      ORDER BY revision DESC,rowid DESC LIMIT 1`)
      .get(agencyId, caseRow.package_id, eventType, caseRow.policy_date, caseRow.policy_date);
    return row ? deadlineView(row) : null;
  }

  function listDeadlines() {
    return { deadlines: db.prepare(`SELECT * FROM program_lifecycle_deadlines WHERE agency_id=?
      ORDER BY package_id,event_type,revision DESC`).all(agencyId).map(deadlineView) };
  }

  function configureDeadline(body, user) {
    exactProgramInput(body, ['packageId', 'eventType', 'expectedRevision', 'effectiveFrom', 'effectiveTo',
      'dueOn', 'citation', 'sourceUrl', 'sourceExcerpt']);
    const pkg = catalog.get(body.packageId);
    if (!pkg || !EVENT_TYPES.has(body.eventType)) fail(400, 'invalid_program_deadline', 'Choose a program source package and a supported event type.');
    if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0
      || !validDate(body.effectiveFrom) || (body.effectiveTo !== null && body.effectiveTo !== undefined
        && (!validDate(body.effectiveTo) || body.effectiveTo < body.effectiveFrom))
      || !validDate(body.dueOn)
      || !validText(body.citation, 5, 500)
      || typeof body.sourceUrl !== 'string' || body.sourceUrl.length > 1000
      || !validText(body.sourceExcerpt, 10, 1200)) {
      fail(400, 'invalid_program_deadline', 'Provide a real due date, effective period, citation, HTTPS source and short source excerpt.');
    }
    let source;
    try { source = new URL(body.sourceUrl); } catch { fail(400, 'invalid_program_deadline', 'The source link must be a valid HTTPS address.'); }
    if (source.protocol !== 'https:' || source.username || source.password) {
      fail(400, 'invalid_program_deadline', 'The source link must be a valid HTTPS address.');
    }
    const id = randomUUID();
    const actor = actorIdentifier(user);
    const createdAt = now();
    let revision;
    withTransaction(db, () => {
      const current = db.prepare(`SELECT MAX(revision) AS revision FROM program_lifecycle_deadlines
        WHERE agency_id=? AND package_id=? AND event_type=?`).get(agencyId, pkg.id, body.eventType).revision ?? 0;
      if (body.expectedRevision !== current) fail(409, 'program_deadline_changed', 'The due-date settings changed. Reload them before adding another version.');
      revision = current + 1;
      db.prepare(`INSERT INTO program_lifecycle_deadlines(id,agency_id,package_id,event_type,revision,effective_from,
        effective_to,due_on,citation,source_url,source_excerpt,actor,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, agencyId, pkg.id, body.eventType, revision, body.effectiveFrom, body.effectiveTo ?? null,
          body.dueOn, body.citation.trim(), source.toString(), body.sourceExcerpt.trim(), actor, createdAt);
      appendAudit(db, { actor, event: 'program.lifecycle_deadline_configured', at: createdAt,
        details: { deadlineId: id, packageId: pkg.id, eventType: body.eventType,
          revision, dueOn: body.dueOn, sourceUrl: source.toString(), sourceCitationHash: evidenceHash(body.citation.trim()) } });
    });
    return { deadline: deadlineView(db.prepare('SELECT * FROM program_lifecycle_deadlines WHERE id=? AND agency_id=?').get(id, agencyId)) };
  }

  return { applicableDeadline, listDeadlines, configureDeadline };
}
