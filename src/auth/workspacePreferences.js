import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';

// A preference is neither an identity nor a grant. Only the authenticated
// identity boundary can address it; no user ID is accepted from an HTTP body.
export const WORKSPACE_PREFERENCES_SCHEMA = `
CREATE TABLE IF NOT EXISTS workspace_preferences (
  subject_hash TEXT PRIMARY KEY, agency_id TEXT NOT NULL
);
`;

export function createWorkspacePreferences({ db }) {
  const subject = (clerkId) => {
    if (typeof clerkId !== 'string' || !/^user_[A-Za-z0-9]{1,100}$/.test(clerkId)) {
      throw new AppError(401, 'sign_in_required', 'Sign in to remember your agency.');
    }
    return createHash('sha256').update(`workspace-preference:${clerkId}`).digest('hex');
  };
  return {
    get: (id) => db.prepare('SELECT agency_id FROM workspace_preferences WHERE subject_hash=?').get(subject(id))?.agency_id ?? null,
    set(id, agencyId) {
      db.prepare('INSERT INTO workspace_preferences VALUES (?, ?) ON CONFLICT(subject_hash) DO UPDATE SET agency_id=excluded.agency_id')
        .run(subject(id), agencyId);
    },
    forget: (id) => db.prepare('DELETE FROM workspace_preferences WHERE subject_hash=?').run(subject(id)),
  };
}
