import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';
import { validateRuleSet } from '../calculation/snapRules.js';
import { canonicalJson } from '../partners/canonicalJson.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { withTransaction } from '../database/openDatabase.js';

const unavailable = () => new AppError(
  503, 'snap_reference_unavailable', 'The dated SNAP reference could not be verified. Try again after the source has been checked.',
);
const digest = (value) => createHash('sha256').update(value).digest('hex');

// Import the existing, cited rules-as-code data as immutable public reference
// versions. Screening resolves the data from SQLite, not from source files.
export function createFederalSnapScreeningReferenceStore(db, packages = []) {
  db.exec(`CREATE TABLE IF NOT EXISTS federal_snap_screening_references (
    id TEXT PRIMARY KEY,
    effective_from TEXT NOT NULL,
    effective_to TEXT NOT NULL,
    reference_json TEXT NOT NULL CHECK (json_valid(reference_json)),
    reference_hash TEXT NOT NULL
  ) STRICT`);
  const prior = db.prepare('SELECT * FROM federal_snap_screening_references WHERE id = ?');
  const insert = db.prepare('INSERT INTO federal_snap_screening_references VALUES (?, ?, ?, ?, ?)');
  withTransaction(db, () => {
    for (const rule of packages.filter(({ program }) => sameCode(program, 'SNAP'))) {
      if (validateRuleSet(rule).length || !rule.sources.every(({ title, url }) => {
        try { return typeof title === 'string' && Boolean(title) && new URL(url).protocol === 'https:'; }
        catch { return false; }
      })) throw new TypeError('Invalid federal SNAP screening reference.');
      const reference = canonicalJson({
        id: rule.id, effective: rule.effective, stateCodes: rule.stateCodes,
        grossMonthlyIncomeLimit: rule.grossMonthlyIncomeLimit, sources: rule.sources,
      });
      const hash = digest(reference);
      const row = prior.get(rule.id);
      if (row && (row.reference_hash !== hash || digest(row.reference_json) !== hash)) {
        throw new TypeError('A federal screening reference changed without a new version.');
      }
      if (!row) insert.run(rule.id, rule.effective.from, rule.effective.to, reference, hash);
    }
  });
  const select = db.prepare(`SELECT r.reference_json, r.reference_hash FROM federal_snap_screening_references r
    WHERE effective_from <= ? AND effective_to >= ?
      AND EXISTS (SELECT 1 FROM json_each(r.reference_json, '$.stateCodes') WHERE upper(value) = upper(?))
    LIMIT 2`);
  return (jurisdiction, date) => {
    const rows = select.all(date, date, jurisdiction);
    if (rows.length === 0) return null;
    if (rows.length > 1 || digest(rows[0].reference_json) !== rows[0].reference_hash) throw unavailable();
    return JSON.parse(rows[0].reference_json);
  };
}

export function createJurisdictionSnapScreeningReferenceReader(db, agencyId, jurisdictionCode) {
  const select = db.prepare(`SELECT snapshot_json, snapshot_hash FROM jurisdiction_income_sources
    WHERE agency_id = ? AND upper(json_extract(snapshot_json, '$.stateCode')) = upper(?)
      AND json_extract(snapshot_json, '$.effectiveFrom') <= ?
      AND COALESCE(json_extract(snapshot_json, '$.effectiveTo'), json_extract(snapshot_json, '$.reviewedOn')) >= ?
    LIMIT 2`);
  return (date) => {
    const rows = select.all(agencyId, jurisdictionCode, date, date);
    if (rows.length === 0) return null;
    if (rows.length > 1 || digest(rows[0].snapshot_json) !== rows[0].snapshot_hash) throw unavailable();
    return JSON.parse(rows[0].snapshot_json);
  };
}
