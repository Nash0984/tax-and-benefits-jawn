import { AppError } from '../errors.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function summarizeDurations(hoursList) {
  if (!hoursList.length) {
    return { count: 0, medianHours: null, meanHours: null, minHours: null, maxHours: null };
  }
  const sorted = [...hoursList].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  const round = (n) => Math.round(n * 100) / 100;
  return {
    count: sorted.length,
    medianHours: round(median),
    meanHours: round(mean),
    minHours: round(sorted[0]),
    maxHours: round(sorted[sorted.length - 1]),
  };
}

export function buildRenewalReport({ db, agencyId, access, programCode = '', from = '', to = '' } = {}) {
  const fail = (message) => { throw new AppError(400, 'invalid_renewal_report_filter', message); };
  if (from && !validDate(from)) fail('Use a valid YYYY-MM-DD start date.');
  if (to && !validDate(to)) fail('Use a valid YYYY-MM-DD end date.');
  if (from && to && from > to) fail('Start date must be on or before end date.');
  if (programCode && (typeof programCode !== 'string' || !/^[A-Za-z0-9_ -]{1,80}$/.test(programCode))) {
    fail('Use a valid program code filter.');
  }

  const conditions = ["e.agency_id=?", "c.agency_id=?", "e.event_type='renewal'"];
  const params = [agencyId, agencyId];
  const assigned = access?.currentCodes();
  if (assigned != null) {
    conditions.push('UPPER(c.program_code) IN (SELECT value FROM json_each(?))');
    params.push(JSON.stringify(assigned));
  }
  if (programCode) {
    conditions.push('UPPER(c.program_code)=UPPER(?)');
    params.push(programCode.trim());
  }
  if (from) {
    conditions.push('substr(e.created_at,1,10)>=?');
    params.push(from);
  }
  if (to) {
    conditions.push('substr(e.created_at,1,10)<=?');
    params.push(to);
  }

  const events = db.prepare(`SELECT e.id,e.case_id,e.initiation_mode,e.status,e.ex_parte_json,e.created_at,e.updated_at,
      c.program_code,c.jurisdiction_code
    FROM program_case_lifecycle_events e
    JOIN program_cases c ON c.id=e.case_id AND c.agency_id=e.agency_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY e.created_at ASC, e.id ASC`).all(...params);

  const revisionStmt = db.prepare(`SELECT action,created_at FROM program_case_lifecycle_revisions
    WHERE agency_id=? AND event_id=? ORDER BY created_at ASC, rowid ASC`);
  const decisionStmt = db.prepare(`SELECT created_at FROM program_case_decisions
    WHERE agency_id=? AND case_id=? AND created_at>=? ORDER BY created_at ASC, rowid ASC LIMIT 1`);

  let exParteInitiated = 0;
  let residentInitiated = 0;
  let exParteReviewReady = 0;
  let exParteRoutedToStaff = 0;
  let informationRequested = 0;
  let processed = 0;
  let unresolved = 0;
  let staffDecisionsRecorded = 0;

  const allProcessedHours = [];
  const exParteProcessedHours = [];
  const infoRequestResponseHours = [];

  for (const row of events) {
    const isExParte = row.initiation_mode === 'agency_ex_parte';
    if (isExParte) exParteInitiated += 1;
    else residentInitiated += 1;

    const exParte = row.ex_parte_json ? JSON.parse(row.ex_parte_json) : null;
    if (isExParte && exParte?.reviewOutcome === 'review_ready') exParteReviewReady += 1;
    else if (isExParte) exParteRoutedToStaff += 1;

    if (row.status === 'processed' || row.status === 'closed') processed += 1;
    else unresolved += 1;

    const revisions = revisionStmt.all(agencyId, row.id);
    if (revisions.some((rev) => rev.action === 'staff_status_needs_information')) {
      informationRequested += 1;
    }

    const firstProcessed = revisions.find((rev) => rev.action === 'staff_status_processed');
    if (firstProcessed) {
      const elapsedHours = (Date.parse(firstProcessed.created_at) - Date.parse(row.created_at)) / 3600000;
      if (Number.isFinite(elapsedHours) && elapsedHours >= 0) {
        allProcessedHours.push(elapsedHours);
        if (isExParte) exParteProcessedHours.push(elapsedHours);
      }
    }

    let openRequestAt = null;
    for (const rev of revisions) {
      if (rev.action === 'staff_status_needs_information') {
        openRequestAt = Date.parse(rev.created_at);
      } else if (rev.action === 'submitted_for_staff_review' && openRequestAt !== null) {
        const elapsedHours = (Date.parse(rev.created_at) - openRequestAt) / 3600000;
        if (Number.isFinite(elapsedHours) && elapsedHours >= 0) {
          infoRequestResponseHours.push(elapsedHours);
        }
        openRequestAt = null;
      }
    }

    const decisionAfterStart = decisionStmt.get(agencyId, row.case_id, row.created_at);
    if (decisionAfterStart) staffDecisionsRecorded += 1;
  }

  return {
    agencyId,
    filters: { programCode: programCode || null, from: from || null, to: to || null },
    counts: {
      totalRenewals: events.length,
      exParteInitiated,
      residentInitiated,
      exParteReviewReady,
      exParteRoutedToStaff,
      informationRequested,
      processed,
      unresolved,
      staffDecisionsRecorded,
    },
    denominators: {
      renewalPathRate: events.length,
      exParteOutcomeRate: exParteInitiated,
      informationRequestRate: events.length,
      staffDecisionRate: events.length,
    },
    elapsedProcessingHours: {
      renewalStartToProcessed: {
        denominator: events.length,
        ...summarizeDurations(allProcessedHours),
      },
      exParteStartToProcessed: {
        denominator: exParteInitiated,
        ...summarizeDurations(exParteProcessedHours),
      },
      informationRequestToResubmission: {
        denominator: informationRequested,
        ...summarizeDurations(infoRequestResponseHours),
      },
    },
    definitions: {
      totalRenewals: 'All renewal lifecycle events recorded in this agency and assigned program scope within the selected date window.',
      exParteInitiated: 'Renewals started via agency-side evidence-first ex parte review before requesting resident information.',
      exParteReviewReady: 'Agency ex parte renewals whose latest dated shared-rule check found reliable case-scoped information sufficient for staff decision review.',
      exParteRoutedToStaff: 'Agency ex parte renewals routed to staff review due to missing, conflicting, stale, unverified, or unsupported pathway criteria.',
      informationRequested: 'Renewals that entered needs_information at least once in their revision history.',
      staffDecisionsRecorded: 'Renewals whose case has a separate authorized human determination recorded on or after the renewal start timestamp.',
      unresolved: 'Renewals currently in draft, submitted, in_review, or needs_information status.',
      elapsedProcessingHours: 'Measured strictly from recorded event and revision timestamps; no projected savings or inferred staff hours are calculated.',
    },
    projectedSavingsIncluded: false,
    inferredStaffHoursSaved: null,
  };
}
