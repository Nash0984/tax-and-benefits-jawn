import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';

export function createPostgresWorkspacePreferences({ pool }) {
  const subject = (clerkId) => {
    if (typeof clerkId !== 'string' || !/^user_[A-Za-z0-9]{1,100}$/.test(clerkId)) {
      throw new AppError(401, 'sign_in_required', 'Sign in to remember your agency.');
    }
    return createHash('sha256').update(`workspace-preference:${clerkId}`).digest('hex');
  };

  return Object.freeze({
    async get(id) {
      const { rows } = await pool.query(
        'SELECT agency_id FROM workspace_preferences WHERE subject_hash = $1',
        [subject(id)],
      );
      return rows[0]?.agency_id ?? null;
    },
    async set(id, agencyId) {
      await pool.query(
        `INSERT INTO workspace_preferences (subject_hash, agency_id)
         VALUES ($1, $2)
         ON CONFLICT (subject_hash) DO UPDATE SET agency_id = excluded.agency_id`,
        [subject(id), agencyId],
      );
    },
    async forget(id) {
      await pool.query(
        'DELETE FROM workspace_preferences WHERE subject_hash = $1',
        [subject(id)],
      );
    },
  });
}
