import { AsyncLocalStorage } from 'node:async_hooks';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';

export const STAFF_PROGRAM_ACCESS_SCHEMA = `
CREATE TABLE IF NOT EXISTS staff_program_assignments (
  agency_id TEXT NOT NULL,
  staff_id INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  program_code TEXT NOT NULL CHECK (program_code <> '' AND program_code = upper(program_code)),
  PRIMARY KEY (agency_id, staff_id, program_code)
) STRICT;
`;

const unavailable = () => new AppError(404, 'program_case_not_found', 'That program case is unavailable.');
const codeOf = (value) => typeof value === 'string' && /^[A-Za-z0-9_ -]{1,80}$/.test(value) ? value.toUpperCase() : null;

export function createStaffProgramAccess({ db, agencyId, clock, platformProgramCodes = () => [] }) {
  const staffRequest = new AsyncLocalStorage();
  const list = db.prepare(`SELECT a.program_code FROM staff_program_assignments a
    JOIN staff_users u ON u.id=a.staff_id AND u.disabled_at IS NULL AND u.platform_owner_id IS NULL
    WHERE a.agency_id=? AND a.staff_id=? ORDER BY a.program_code`);
  const has = db.prepare(`SELECT 1 FROM staff_program_assignments a
    JOIN staff_users u ON u.id=a.staff_id AND u.disabled_at IS NULL AND u.platform_owner_id IS NULL
    WHERE a.agency_id=? AND a.staff_id=? AND a.program_code=?`);
  const member = db.prepare(`SELECT id FROM staff_users WHERE username=? AND platform_owner_id IS NULL`);
  const programsByPerson = db.prepare('SELECT DISTINCT program_code FROM program_cases WHERE agency_id=? AND person_id=? ORDER BY program_code');
  const byPerson = db.prepare('SELECT 1 FROM program_cases WHERE agency_id=? AND person_id=? LIMIT 1');
  const byCase = db.prepare('SELECT program_code FROM program_cases WHERE agency_id=? AND id=?');
  const codesFor = (user) => {
    if (!user) return [];
    if (user.isPlatformOwner === true) {
      return [...new Set(platformProgramCodes().map(codeOf).filter(Boolean))].sort();
    }
    return list.all(agencyId, user.id).map((row) => row.program_code);
  };
  const currentCodes = () => {
    const user = staffRequest.getStore();
    return user ? codesFor(user) : null;
  };

  function canAccess(user, programCode) {
    const code = codeOf(programCode);
    if (!user || !code) return false;
    if (user.isPlatformOwner === true) return codesFor(user).includes(code);
    return Boolean(has.get(agencyId, user.id, code));
  }
  function requireProgram(programCode, user = staffRequest.getStore()) {
    if (!canAccess(user, programCode)) {
      throw new AppError(403, 'staff_program_access_required', 'Ask an agency administrator for an assignment to this program.');
    }
  }
  function checkCaseProgram(programCode) {
    const user = staffRequest.getStore();
    if (user && !canAccess(user, programCode)) throw unavailable();
  }
  function requireCase(caseId) {
    const row = byCase.get(agencyId, caseId);
    if (!row) throw unavailable();
    checkCaseProgram(row.program_code);
  }
  function requirePersonProgram(personId) {
    const rows = typeof personId === 'string' ? programsByPerson.all(agencyId, personId) : [];
    if (rows.length) {
      for (const row of rows) checkCaseProgram(row.program_code);
    } else requireProgram('SNAP');
  }
  function isProgramCasePerson(personId) {
    return Boolean(byPerson.get(agencyId, personId));
  }
  function requireLegacyPerson(personId) {
    if (isProgramCasePerson(personId)) throw unavailable();
  }
  function requireNoticeCase(caseId, noticeId) {
    const notice = db.prepare(`SELECT 1 FROM program_case_notices WHERE id=? AND agency_id=? AND case_id=?`)
      .get(noticeId, agencyId, caseId);
    if (!notice) throw unavailable();
    requireCase(caseId);
  }

  function change(username, input, actor, availableCodes) {
    const code = codeOf(input?.programCode);
    if (!code || !availableCodes.includes(code) || typeof input.granted !== 'boolean'
      || Object.keys(input).sort().join(',') !== 'granted,programCode') {
      throw new AppError(400, 'invalid_staff_program_assignment', 'Choose one available program and whether to assign or remove it.');
    }
    return withTransaction(db, () => {
      const target = member.get(username);
      if (!target) throw new AppError(404, 'user_not_found', 'No such agency staff account.');
      const { changes } = input.granted
        ? db.prepare(`INSERT INTO staff_program_assignments(agency_id,staff_id,program_code) VALUES(?,?,?)
            ON CONFLICT(agency_id,staff_id,program_code) DO NOTHING`).run(agencyId, target.id, code)
        : db.prepare(`DELETE FROM staff_program_assignments WHERE agency_id=? AND staff_id=? AND program_code=?`)
          .run(agencyId, target.id, code);
      if (changes) appendAudit(db, {
        actor: `staff:${actor.id}`, at: clock().toISOString(),
        event: input.granted ? 'staff.program_assigned' : 'staff.program_removed',
        details: { userId: target.id, programCode: code },
      });
      return { programCode: code, granted: input.granted };
    });
  }

  return {
    runStaff: (user, handler) => staffRequest.run(user, handler),
    codesFor, currentCodes, requireProgram, canAccess, checkCaseProgram, requireCase, requirePersonProgram, requireNoticeCase, change,
    isProgramCasePerson, requireLegacyPerson,
    canAccessPerson: (personId, codes) => {
      const programs = programsByPerson.all(agencyId, personId).map((row) => codeOf(row.program_code));
      return (programs.length ? programs : ['SNAP']).every((program) => codes.includes(program));
    },
    assignmentsFor: (userId) => db.prepare(`SELECT program_code FROM staff_program_assignments
      WHERE agency_id=? AND staff_id=? ORDER BY program_code`).all(agencyId, userId).map((row) => row.program_code),
  };
}
