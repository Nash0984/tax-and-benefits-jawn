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

// Import the cited rules-as-code data as an append-only list of immutable
// versions, as programReferenceReleaseJournal.js does for program references.
// A rule file whose content changes is appended under the same id with a new
// hash and a higher sequence; earlier versions stay readable by their hash, so
// a filing that pinned one can still be checked. Screening reads the highest
// sequence of each id. Every read and every load checks the stored hash.
const VERSIONS = 'federal_snap_screening_reference_versions';
const LEGACY = 'federal_snap_screening_references';

export const FEDERAL_SNAP_SCREENING_REFERENCE_SCHEMA = `
CREATE TABLE IF NOT EXISTS federal_snap_screening_reference_versions (
  sequence INTEGER PRIMARY KEY,
  id TEXT NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT NOT NULL,
  reference_json TEXT NOT NULL CHECK (json_valid(reference_json)),
  reference_hash TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS federal_snap_screening_reference_versions_id
  ON federal_snap_screening_reference_versions(id, sequence DESC);
`;

export function createFederalSnapScreeningReferenceStore(db, packages = []) {
  const legacy = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(LEGACY);
  const latest = db.prepare(`SELECT * FROM ${VERSIONS} WHERE id = ? ORDER BY sequence DESC LIMIT 1`);
  const insert = db.prepare(`INSERT INTO ${VERSIONS}(id, effective_from, effective_to, reference_json, reference_hash)
    VALUES (?, ?, ?, ?, ?)`);
  const intact = (row) => digest(row.reference_json) === row.reference_hash;
  withTransaction(db, () => {
    // Databases made before versioning hold one row per id. Keep that row as
    // the first version so filings that pinned its hash stay checkable.
    if (legacy) {
      db.exec(`INSERT INTO ${VERSIONS}(id, effective_from, effective_to, reference_json, reference_hash)
        SELECT l.id, l.effective_from, l.effective_to, l.reference_json, l.reference_hash FROM ${LEGACY} l
        WHERE NOT EXISTS (SELECT 1 FROM ${VERSIONS} v WHERE v.id = l.id) ORDER BY l.rowid`);
    }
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
      const row = latest.get(rule.id);
      if (row && !intact(row)) throw new TypeError('A stored federal screening reference failed its integrity check.');
      if (!row || row.reference_hash !== hash) insert.run(rule.id, rule.effective.from, rule.effective.to, reference, hash);
    }
  });
  const select = db.prepare(`SELECT r.reference_json, r.reference_hash FROM ${VERSIONS} r
    WHERE r.sequence IN (SELECT max(sequence) FROM ${VERSIONS} GROUP BY id)
      AND effective_from <= ? AND effective_to >= ?
      AND EXISTS (SELECT 1 FROM json_each(r.reference_json, '$.stateCodes') WHERE upper(value) = upper(?))
    LIMIT 2`);
  const byHash = db.prepare(`SELECT reference_json, reference_hash FROM ${VERSIONS}
    WHERE id = ? AND reference_hash = ? ORDER BY sequence DESC LIMIT 1`);
  const read = (jurisdiction, date) => {
    const rows = select.all(date, date, jurisdiction);
    if (rows.length === 0) return null;
    if (rows.length > 1 || !intact(rows[0])) throw unavailable();
    return JSON.parse(rows[0].reference_json);
  };
  // The exact version a filing pinned, current or not.
  read.version = (id, hash) => {
    const row = byHash.get(id, hash);
    if (!row) return null;
    if (!intact(row)) throw unavailable();
    return JSON.parse(row.reference_json);
  };
  return read;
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
