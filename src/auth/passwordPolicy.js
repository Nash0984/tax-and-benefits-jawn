// The minimum length for a new or changed staff password. It lives in the agency database, so every password check
// reads the current value. Existing passwords are never re-checked, so a change never locks anyone out.
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';

export const DEFAULT_MINIMUM_PASSWORD_LENGTH = 8;
export const PASSWORD_LENGTH_FLOOR = 6;
export const PASSWORD_LENGTH_CEILING = 64;
export const MAXIMUM_PASSWORD_LENGTH = 200;

const SETTING_KEY = 'password_minimum_length';

const inRange = (value) => Number.isInteger(value) && value >= PASSWORD_LENGTH_FLOOR && value <= PASSWORD_LENGTH_CEILING;

export function createPasswordPolicy({ db, clock = () => new Date() }) {
  const read = () => db.prepare('SELECT value, updated_at, updated_by FROM agency_settings WHERE key = ?').get(SETTING_KEY);

  // A stored value outside 6 to 64 is ignored, so a damaged row can never push the minimum below the floor.
  function minimumLength() {
    const stored = Number(read()?.value);
    return inRange(stored) ? stored : DEFAULT_MINIMUM_PASSWORD_LENGTH;
  }

  function settings() {
    const row = read();
    return {
      minimumLength: minimumLength(),
      defaultLength: DEFAULT_MINIMUM_PASSWORD_LENGTH,
      floor: PASSWORD_LENGTH_FLOOR,
      ceiling: PASSWORD_LENGTH_CEILING,
      maximumLength: MAXIMUM_PASSWORD_LENGTH,
      updatedAt: row?.updated_at ?? null,
    };
  }

  function setMinimumLength(value, actor) {
    if (!inRange(value)) {
      throw new AppError(400, 'invalid_value', `The minimum password length is a whole number from ${PASSWORD_LENGTH_FLOOR} to ${PASSWORD_LENGTH_CEILING}.`);
    }
    return withTransaction(db, () => {
      const at = clock().toISOString();
      const previous = minimumLength();
      if (value !== previous || !read()) {
        db.prepare(`INSERT INTO agency_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
          .run(SETTING_KEY, String(value), at, actor.label);
      }
      if (value !== previous) {
        appendAudit(db, {
          actor: actor.label, event: 'settings.password_minimum_length_changed', at,
          details: { setting: SETTING_KEY, oldValue: previous, newValue: value, changedBy: actor.reference },
        });
      }
      return settings();
    });
  }

  return { minimumLength, settings, setMinimumLength };
}
