import { AppError } from '../errors.js';

const ACTIONS = {
  'staff.created': 'Staff grant created',
  'staff.clerk_link_issued': 'Access link issued',
  'staff.clerk_linked': 'Access link consumed',
  'staff.enabled': 'Staff access enabled',
  'staff.disabled': 'Staff access disabled',
  'staff.updated': 'Staff details or role updated',
  'staff.program_assigned': 'Program assigned',
  'staff.program_removed': 'Program assignment removed',
};
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const PAGE_SIZE = 50;

// Read-only, explicit projection: never return audit rows or spread their details.
// In particular, the chain hashes and unrelated household events stay server-side.
export function readStaffAccessHistory(db, before = null) {
  if (before !== null && (!/^[1-9][0-9]*$/.test(before) || !Number.isSafeInteger(Number(before)))) {
    throw new AppError(400, 'invalid_value', 'Choose a valid history page.');
  }
  const rows = db.prepare(`SELECT seq, at, actor, event, details_json FROM audit_log
    WHERE case_id IS NULL AND event IN (${Object.keys(ACTIONS).map(() => '?').join(', ')}) AND seq < ?
    ORDER BY seq DESC LIMIT ?`)
    .all(...Object.keys(ACTIONS), before === null ? Number.MAX_SAFE_INTEGER : Number(before), PAGE_SIZE + 1);
  const accountById = db.prepare('SELECT username FROM staff_users WHERE id = ?');
  const legacyActor = db.prepare('SELECT username FROM staff_users WHERE display_name = ? OR username = ? LIMIT 2');
  const usernameForId = (id) => Number.isSafeInteger(id) && id > 0 ? accountById.get(id)?.username : undefined;
  const history = rows.slice(0, PAGE_SIZE).map((row) => {
    const details = JSON.parse(row.details_json);
    const programChange = row.event === 'staff.program_assigned' || row.event === 'staff.program_removed';
    const targetAccount = programChange || row.event === 'staff.clerk_link_issued' || row.event === 'staff.clerk_linked'
      ? usernameForId(details.userId) ?? 'Unavailable account'
      : typeof details.username === 'string' && USERNAME.test(details.username) ? details.username : 'Unavailable account';
    let actor;
    if (/^staff:[1-9][0-9]*$/.test(row.actor)) {
      actor = usernameForId(Number(row.actor.slice(6))) ?? 'Unavailable staff account';
    } else if (row.actor === 'Clerk account linking') {
      actor = targetAccount === 'Unavailable account' ? 'Account holder' : targetAccount;
    } else if (row.actor === 'staff-admin script') {
      actor = 'Private staff administration';
    } else if (['Clerk owner setup', 'owner setup'].includes(row.actor)) {
      actor = 'Owner setup';
    } else {
      // Older events used display names or free-form operator labels. Resolve only
      // agency accounts; do not expose arbitrary historical strings as identity data.
      const matches = legacyActor.all(row.actor, row.actor);
      actor = matches.length === 1 ? matches[0].username : 'Agency operator (legacy record)';
    }
    const action = programChange && /^[A-Z0-9_ -]{1,80}$/.test(details.programCode)
      ? `${ACTIONS[row.event]}: ${details.programCode}` : ACTIONS[row.event];
    return { actor, targetAccount, action, timestamp: row.at };
  });
  return { history, nextBefore: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].seq : null };
}
