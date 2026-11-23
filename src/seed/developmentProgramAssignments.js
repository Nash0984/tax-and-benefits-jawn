import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { DEVELOPMENT_ACCOUNT_ROLES, developmentAccount } from './developmentAccounts.js';

const validAgencyId = (value) => typeof value === 'string' && /^[a-z0-9-]{3,64}$/.test(value);

function normalizeProgramCode(value) {
  if (typeof value !== 'string') throw new TypeError('Program assignments must use valid program codes.');
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9_ -]{1,80}$/.test(code)) throw new TypeError('Program assignments must use valid program codes.');
  return code;
}

export function assignDevelopmentProgramAccess({ db, agencyId, programCodes, clock = () => new Date() }) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Development program assignments are disabled in production.');
  }
  if (!db || typeof db.prepare !== 'function' || !validAgencyId(agencyId) || !Array.isArray(programCodes)) {
    throw new TypeError('A development agency database, agency ID, and program-code list are required.');
  }

  const codes = [...new Set(programCodes.map(normalizeProgramCode))];
  const accounts = db.prepare(`SELECT d.username, d.external_id, d.agency_id, d.kind,
      u.id, u.role, u.disabled_at, u.platform_owner_id, u.is_owner
    FROM development_staff_accounts d
    JOIN staff_users u ON u.username=d.username
    WHERE d.agency_id=?
    ORDER BY d.kind`).all(agencyId);
  const byKind = new Map(accounts.map((account) => [account.kind, account]));
  const assignments = [];
  const skippedKinds = [];

  for (const role of DEVELOPMENT_ACCOUNT_ROLES) {
    const account = byKind.get(role.kind);
    const expected = developmentAccount(agencyId, role.kind);
    if (!account || account.username !== expected.username || account.external_id !== expected.externalId
      || account.agency_id !== agencyId || account.role !== role.role) {
      throw new Error(`The ${role.label.toLowerCase()} development account is not correctly provisioned.`);
    }
    if (account.disabled_at !== null || account.platform_owner_id !== null
      || (role.kind === 'agency-owner' && account.is_owner !== 1)) {
      skippedKinds.push(role.kind);
      continue;
    }
    assignments.push(...codes.map((programCode) => ({ staffId: account.id, username: account.username, programCode })));
  }

  let assignmentsAdded = 0;
  const add = db.prepare(`INSERT INTO staff_program_assignments(agency_id, staff_id, program_code)
    VALUES(?,?,?) ON CONFLICT(agency_id, staff_id, program_code) DO NOTHING`);
  withTransaction(db, () => {
    for (const assignment of assignments) {
      const result = add.run(agencyId, assignment.staffId, assignment.programCode);
      if (result.changes === 0) continue;
      assignmentsAdded += 1;
      appendAudit(db, {
        actor: 'development-account-provisioning',
        at: clock().toISOString(),
        event: 'staff.program_assigned',
        details: {
          userId: assignment.staffId,
          programCode: assignment.programCode,
          provenance: 'development-account-provisioning',
        },
      });
    }
  });

  return {
    assignmentsAdded,
    programCodes: codes,
    assignedAccounts: [...new Set(assignments.map(({ username }) => username))],
    skippedKinds,
  };
}
