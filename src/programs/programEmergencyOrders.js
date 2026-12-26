import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { actorIdentifier } from '../audit/actorIdentity.js';
import { withTransaction } from '../database/openDatabase.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { exactProgramInput } from './programCaseStore.js';
import { familyForSourceProgram, listProgramFamilies } from './programFamilies.js';

// One emergency order, recorded once, moves due dates on cases that are already open. It never makes a date
// earlier, and the date it replaced stays in program_due_date_changes with the order that moved it.
export const DUE_DATE_KINDS = Object.freeze(['renewal', 'change_report', 'information_request', 'review_request']);

// 7 CFR 272.3(c)(1): only the Food and Nutrition Service may waive a SNAP rule, so a state or local order cannot.
// 42 CFR 431.221(d): a Medicaid agency may not allow more than 90 days from the notice to ask for a hearing.
const MEDICAID_REVIEW_DAYS = 90;
export const FEDERAL_APPROVALS = Object.freeze({
  SNAP: { agency: 'Food and Nutrition Service', citation: '7 CFR 272.3(c)', url: 'https://www.ecfr.gov/current/title-7/section-272.3' },
  MEDICAID: { agency: 'Centers for Medicare & Medicaid Services', citation: '42 CFR 431.221(d)', url: 'https://www.ecfr.gov/current/title-42/section-431.221' },
});

const DAY_MS = 86400000;
const familyNames = new Map([...listProgramFamilies().map(({ id, name }) => [id, name]), ['NYC_SNA', 'Safety Net Assistance (New York City)']]);
// Source packages that use a short code for a family the directory already names.
const SHORT_CODES = new Map([['AOTC', 'EDUCATION_TAX_CREDITS'], ['CDCC', 'DEPENDENT_CARE_TAX_CREDIT'], ['SEBT', 'SUMMER_EBT']]);
const invalid = (message) => { throw new AppError(400, 'invalid_emergency_order', message); };
const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const validText = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max
  && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);

/** The program family for a case. A code with no known family stands alone under its own code. */
export function emergencyOrderFamily(programCode) {
  const known = familyForSourceProgram(programCode);
  if (known) return known;
  const code = String(programCode).toUpperCase();
  return SHORT_CODES.get(code) ?? code.split(/[^A-Z0-9]+/).find((part) => familyNames.has(part)) ?? code;
}

function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 1000) invalid('Use a full https:// link.');
  let link;
  try { link = new URL(value); } catch { invalid('Use a full https:// link.'); }
  if (link.protocol !== 'https:' || link.username || link.password) invalid('Use a full https:// link.');
  return link.toString();
}

const orderSummary = (order) => ({ id: order.id, title: order.title, issuedBy: order.issued_by, issuedOn: order.issued_on,
  reason: order.reason, sourceUrl: order.source_url });

/** Every time an emergency order moved one due date, oldest first. Shared by staff and resident pages. */
export function dueDateChanges(db, agencyId, kind, subjectId) {
  return db.prepare(`SELECT d.previous_due_on,d.new_due_on,d.changed_at,o.* FROM program_due_date_changes d
    JOIN program_emergency_orders o ON o.id=d.order_id AND o.agency_id=d.agency_id
    WHERE d.agency_id=? AND d.kind=? AND d.subject_id=? ORDER BY d.sequence`).all(agencyId, kind, subjectId)
    .map((item) => ({ previousDueOn: item.previous_due_on, newDueOn: item.new_due_on, changedAt: item.changed_at,
      order: orderSummary(item) }));
}

export function createProgramEmergencyOrders({ db, agencyId, store, catalog, access }) {
  const now = () => store.now();
  const today = () => now().slice(0, 10);

  function approvalsFor(orderId) {
    return db.prepare(`SELECT family_id,reference,approved_on,source_url,created_at FROM program_emergency_order_approvals
      WHERE agency_id=? AND order_id=? ORDER BY family_id`).all(agencyId, orderId)
      .map((item) => ({ familyId: item.family_id, reference: item.reference, approvedOn: item.approved_on,
        sourceUrl: item.source_url, recordedAt: item.created_at }));
  }
  const settings = (row) => ({ id: row.id, families: JSON.parse(row.families_json), kinds: JSON.parse(row.kinds_json),
    jurisdictionCode: row.jurisdiction_code, dueFrom: row.due_from, dueThrough: row.due_through, newDueOn: row.new_due_on,
    approved: new Set(approvalsFor(row.id).map(({ familyId }) => familyId)) });

  // Open work only: a finished report, an answered request or a review already asked for has no date left to move.
  function openDueDates(kind, { dueFrom, dueThrough }, caseId) {
    const scope = caseId ? ' AND c.id=?' : '';
    const args = caseId ? [caseId] : [];
    const columns = 'c.id AS case_id,c.program_code,c.jurisdiction_code';
    if (kind === 'information_request') {
      return db.prepare(`SELECT r.id AS subject_id,r.due_on,NULL AS notice_at,${columns} FROM program_case_information_requests r
        JOIN program_cases c ON c.id=r.case_id AND c.agency_id=r.agency_id
        WHERE r.agency_id=? AND r.status='open' AND r.due_on BETWEEN ? AND ?${scope}`).all(agencyId, dueFrom, dueThrough, ...args);
    }
    if (kind === 'review_request') {
      return db.prepare(`SELECT * FROM (SELECT r.id AS subject_id,r.reviewed_at AS notice_at,${columns},
          COALESCE((SELECT d.new_due_on FROM program_due_date_changes d WHERE d.agency_id=r.agency_id AND d.kind='review_request'
            AND d.subject_id=r.id ORDER BY d.sequence DESC LIMIT 1),r.appeal_deadline_on) AS due_on
        FROM program_case_notice_revisions r
        JOIN program_case_notices n ON n.id=r.notice_id AND n.agency_id=r.agency_id AND n.current_revision=r.revision
        JOIN program_cases c ON c.id=r.case_id AND c.agency_id=r.agency_id
        WHERE r.agency_id=? AND r.status='approved' AND NOT EXISTS (SELECT 1 FROM program_case_appeals a
          WHERE a.agency_id=r.agency_id AND a.notice_id=r.notice_id)${scope})
        WHERE due_on BETWEEN ? AND ?`).all(agencyId, ...args, dueFrom, dueThrough);
    }
    return db.prepare(`SELECT e.id AS subject_id,e.due_on,NULL AS notice_at,${columns} FROM program_case_lifecycle_events e
      JOIN program_cases c ON c.id=e.case_id AND c.agency_id=e.agency_id
      WHERE e.agency_id=? AND e.event_type=? AND e.status NOT IN ('processed','closed') AND e.due_on BETWEEN ? AND ?${scope}`)
      .all(agencyId, kind, dueFrom, dueThrough, ...args);
  }

  function needsApproval(order, item, kind) {
    const family = emergencyOrderFamily(item.program_code);
    if (order.approved.has(family)) return null;
    if (family === 'SNAP') return family;
    if (family === 'MEDICAID' && kind === 'review_request' && item.notice_at
      && Date.parse(order.newDueOn) > Date.parse(item.notice_at.slice(0, 10)) + MEDICAID_REVIEW_DAYS * DAY_MS) return family;
    return null;
  }

  function plan(order, caseId) {
    const moves = [];
    const waiting = [];
    for (const kind of order.kinds) {
      for (const item of openDueDates(kind, order, caseId)) {
        if (item.due_on >= order.newDueOn || !order.families.includes(emergencyOrderFamily(item.program_code))
          || (order.jurisdictionCode && !sameCode(order.jurisdictionCode, item.jurisdiction_code))) continue;
        const family = needsApproval(order, item, kind);
        (family ? waiting : moves).push({ ...item, kind, ...(family ? { family } : {}) });
      }
    }
    return { moves, waiting };
  }

  function apply(order, caseId) {
    const { moves } = plan(order, caseId);
    const at = now();
    for (const item of moves) {
      db.prepare(`INSERT INTO program_due_date_changes(agency_id,order_id,case_id,kind,subject_id,previous_due_on,new_due_on,changed_at)
        VALUES(?,?,?,?,?,?,?,?)`).run(agencyId, order.id, item.case_id, item.kind, item.subject_id, item.due_on, order.newDueOn, at);
      if (item.kind === 'information_request') {
        db.prepare('UPDATE program_case_information_requests SET due_on=? WHERE id=? AND agency_id=?').run(order.newDueOn, item.subject_id, agencyId);
      } else if (item.kind !== 'review_request') {
        db.prepare('UPDATE program_case_lifecycle_events SET due_on=? WHERE id=? AND agency_id=?').run(order.newDueOn, item.subject_id, agencyId);
      }
      // An approved notice is never rewritten. Its first date stays, and the moved date is read from the change.
      store.audit('system:emergency-order', 'program.due_date_moved_by_emergency_order',
        { id: item.case_id, program_code: item.program_code, jurisdiction_code: item.jurisdiction_code },
        { orderId: order.id, kind: item.kind, subjectId: item.subject_id, previousDueOn: item.due_on, newDueOn: order.newDueOn });
    }
    return moves.length;
  }

  /** Called inside the transaction that gives a case a new due date, so an order in force covers it too. */
  function applyToCase(caseId) {
    for (const row of db.prepare(`SELECT * FROM program_emergency_orders WHERE agency_id=? AND ended_at IS NULL
      ORDER BY created_at,rowid`).all(agencyId)) apply(settings(row), caseId);
  }

  const countBy = (items, key) => items.reduce((counts, item) => ({ ...counts, [item[key]]: (counts[item[key]] ?? 0) + 1 }), {});
  const planCounts = ({ moves, waiting }) => ({ moves: moves.length, movesByKind: countBy(moves, 'kind'),
    waiting: waiting.length, waitingByFamily: countBy(waiting, 'family') });

  function choices(user) {
    const codes = new Set((access?.currentCodes() ?? catalog.list().map(({ programCode }) => programCode)).map((code) => code.toUpperCase()));
    const packages = catalog.list().filter((item) => item.current && codes.has(item.programCode.toUpperCase()));
    const families = new Set([...codes].map(emergencyOrderFamily).filter((id) => id !== 'UNMAPPED'));
    return { canManage: user?.role === 'admin' || user?.isPlatformOwner === true,
      programs: [...families].map((id) => ({ id, name: familyNames.get(id) ?? id })).sort((a, b) => a.name.localeCompare(b.name)),
      jurisdictions: [...new Set(packages.map(({ jurisdictionCode }) => jurisdictionCode.toUpperCase()))]
        .filter((code) => code !== 'UNMAPPED').sort(),
      federalApprovals: FEDERAL_APPROVALS };
  }

  function view(row) {
    const order = settings(row);
    const moved = db.prepare(`SELECT kind,COUNT(*) AS n FROM program_due_date_changes WHERE agency_id=? AND order_id=? GROUP BY kind`)
      .all(agencyId, row.id);
    const { waiting } = row.ended_at ? { waiting: [] } : plan(order);
    return { ...orderSummary(row), programs: order.families.map((id) => ({ id, name: familyNames.get(id) ?? id })),
      jurisdictionCode: order.jurisdictionCode, kinds: order.kinds, dueFrom: order.dueFrom, dueThrough: order.dueThrough,
      newDueOn: order.newDueOn, approvals: approvalsFor(row.id), recordedAt: row.created_at, endedAt: row.ended_at, endNote: row.end_note,
      moved: moved.reduce((sum, item) => sum + item.n, 0), movedByKind: Object.fromEntries(moved.map((item) => [item.kind, item.n])),
      waiting: waiting.length, waitingByFamily: countBy(waiting, 'family') };
  }
  const find = (id) => {
    const row = db.prepare('SELECT * FROM program_emergency_orders WHERE id=? AND agency_id=?').get(id, agencyId);
    if (!row) throw new AppError(404, 'emergency_order_not_found', 'That emergency order is unavailable.');
    return row;
  };
  function list(user) {
    return { ...choices(user), asOf: today(), orders: db.prepare(`SELECT * FROM program_emergency_orders WHERE agency_id=?
      ORDER BY ended_at IS NOT NULL,created_at DESC,rowid DESC`).all(agencyId).map(view) };
  }

  // An administrator can move dates only in programs assigned to them.
  function requireFamilies(families, user) {
    const allowed = new Set((access?.currentCodes() ?? []).map((code) => code.toUpperCase()));
    if (!access || user?.isPlatformOwner === true) return;
    const used = db.prepare('SELECT DISTINCT program_code FROM program_cases WHERE agency_id=?').all(agencyId)
      .map(({ program_code: code }) => code.toUpperCase()).filter((code) => families.includes(emergencyOrderFamily(code)));
    const known = new Set([...allowed].map(emergencyOrderFamily));
    if (families.some((family) => !known.has(family)) || used.some((code) => !allowed.has(code))) {
      throw new AppError(403, 'staff_program_access_required', 'This order covers a program you are not assigned to. Ask an agency administrator for an assignment first.');
    }
  }

  function approvalInput(value) {
    exactProgramInput(value, ['familyId', 'reference', 'approvedOn', 'sourceUrl']);
    if (!Object.hasOwn(FEDERAL_APPROVALS, value.familyId)) invalid('Federal approval is recorded for SNAP or Medicaid.');
    if (!validText(value.reference, 3, 200) || !validDate(value.approvedOn) || value.approvedOn > today()) {
      invalid('Give the approval’s reference and the date it was approved, today or earlier.');
    }
    return { familyId: value.familyId, reference: value.reference.trim(), approvedOn: value.approvedOn,
      sourceUrl: value.sourceUrl ? httpsUrl(value.sourceUrl) : null };
  }

  function orderInput(body, user) {
    exactProgramInput(body, ['title', 'issuedBy', 'issuedOn', 'reason', 'sourceUrl', 'families', 'jurisdictionCode', 'kinds',
      'dueFrom', 'dueThrough', 'newDueOn', 'approvals']);
    if (!validText(body.title, 3, 200) || !validText(body.issuedBy, 3, 200) || !validText(body.reason, 10, 500)) {
      invalid('Give the order’s name, who issued it, and a short reason people will understand.');
    }
    if (!validDate(body.issuedOn) || body.issuedOn > today()) invalid('Give the date the order was issued, today or earlier.');
    if (!validDate(body.dueFrom) || !validDate(body.dueThrough) || body.dueThrough < body.dueFrom) {
      invalid('Give the first and last due dates the order covers.');
    }
    if (!validDate(body.newDueOn) || body.newDueOn <= body.dueThrough || body.newDueOn < today()) {
      invalid('The new due date must be after the last due date the order covers, and not in the past.');
    }
    const unique = (value, allowed) => Array.isArray(value) && value.length && new Set(value).size === value.length && value.every(allowed);
    const { programs, jurisdictions } = choices(user);
    if (!unique(body.families, (id) => programs.some((program) => program.id === id))) invalid('Choose at least one program the order covers.');
    if (!unique(body.kinds, (kind) => DUE_DATE_KINDS.includes(kind))) invalid('Choose at least one kind of due date.');
    const jurisdictionCode = body.jurisdictionCode ?? null;
    if (jurisdictionCode !== null && !jurisdictions.includes(jurisdictionCode)) invalid('Choose a jurisdiction from the list.');
    const approvals = (body.approvals ?? []).map(approvalInput);
    if (new Set(approvals.map(({ familyId }) => familyId)).size !== approvals.length
      || approvals.some(({ familyId }) => !body.families.includes(familyId))) invalid('Record one federal approval for each program the order covers.');
    requireFamilies(body.families, user);
    return { title: body.title.trim(), issuedBy: body.issuedBy.trim(), issuedOn: body.issuedOn, reason: body.reason.trim(),
      sourceUrl: httpsUrl(body.sourceUrl), families: [...body.families].sort(), kinds: DUE_DATE_KINDS.filter((kind) => body.kinds.includes(kind)),
      jurisdictionCode, dueFrom: body.dueFrom, dueThrough: body.dueThrough, newDueOn: body.newDueOn, approvals,
      approved: new Set(approvals.map(({ familyId }) => familyId)) };
  }

  function preview(body, user) {
    return planCounts(plan(orderInput(body, user)));
  }

  function saveApproval(orderId, approval, actor) {
    db.prepare(`INSERT INTO program_emergency_order_approvals(order_id,agency_id,family_id,reference,approved_on,source_url,actor,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(orderId, agencyId, approval.familyId, approval.reference, approval.approvedOn, approval.sourceUrl, actor, now());
  }
  const audit = (actor, event, details) => appendAudit(db, { actor, event, at: now(), details });

  function record(body, user) {
    const order = orderInput(body, user);
    const actor = actorIdentifier(user);
    const id = randomUUID();
    withTransaction(db, () => {
      if (db.prepare(`SELECT 1 FROM program_emergency_orders WHERE agency_id=? AND ended_at IS NULL AND title=? COLLATE NOCASE
        AND issued_on=? AND due_from=? AND due_through=? AND new_due_on=?`)
        .get(agencyId, order.title, order.issuedOn, order.dueFrom, order.dueThrough, order.newDueOn)) {
        throw new AppError(409, 'emergency_order_already_recorded', 'This order is already recorded with the same dates.');
      }
      db.prepare(`INSERT INTO program_emergency_orders(id,agency_id,title,issued_by,issued_on,reason,source_url,families_json,
        jurisdiction_code,kinds_json,due_from,due_through,new_due_on,actor,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, agencyId, order.title, order.issuedBy, order.issuedOn, order.reason, order.sourceUrl, JSON.stringify(order.families),
          order.jurisdictionCode, JSON.stringify(order.kinds), order.dueFrom, order.dueThrough, order.newDueOn, actor, now());
      for (const approval of order.approvals) saveApproval(id, approval, actor);
      audit(actor, 'program.emergency_order_recorded', { orderId: id, title: order.title, families: order.families,
        jurisdictionCode: order.jurisdictionCode, kinds: order.kinds, dueFrom: order.dueFrom, dueThrough: order.dueThrough,
        newDueOn: order.newDueOn, sourceUrl: order.sourceUrl, approvals: order.approvals.map(({ familyId, reference }) => ({ familyId, reference })) });
      apply({ ...order, id });
    });
    return view(find(id));
  }

  function requireActive(id) {
    const row = find(id);
    if (row.ended_at) throw new AppError(409, 'emergency_order_ended', 'This order has ended and no longer moves dates.');
    return row;
  }

  function recordApproval(id, body, user) {
    const approval = approvalInput(body);
    const actor = actorIdentifier(user);
    withTransaction(db, () => {
      const order = settings(requireActive(id));
      if (!order.families.includes(approval.familyId)) invalid('This order does not cover that program.');
      requireFamilies([approval.familyId], user);
      if (order.approved.has(approval.familyId)) throw new AppError(409, 'emergency_order_already_approved', 'The federal approval is already recorded.');
      saveApproval(id, approval, actor);
      audit(actor, 'program.emergency_order_approval_recorded', { orderId: id, familyId: approval.familyId, reference: approval.reference,
        approvedOn: approval.approvedOn });
      apply(settings(find(id)));
    });
    return view(find(id));
  }

  // Ending an order never moves a date back: a household may already be relying on the later one.
  function end(id, body, user) {
    exactProgramInput(body, ['note']);
    if (!validText(body.note, 10, 500)) invalid('Say why this order is ending, in 10 to 500 characters.');
    const actor = actorIdentifier(user);
    withTransaction(db, () => {
      requireFamilies(settings(requireActive(id)).families, user);
      db.prepare('UPDATE program_emergency_orders SET ended_at=?,ended_by=?,end_note=? WHERE id=? AND agency_id=?')
        .run(now(), actor, body.note.trim(), id, agencyId);
      audit(actor, 'program.emergency_order_ended', { orderId: id, datesMovedBack: false });
    });
    return view(find(id));
  }

  return { list, preview, record, recordApproval, end, applyToCase };
}
