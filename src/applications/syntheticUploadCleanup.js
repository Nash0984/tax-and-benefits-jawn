import { readFileSync } from 'node:fs';

export const SYNTHETIC_WORKFLOW_SEED_VERSION = 'synthetic-workflows-v1';
export const SYNTHETIC_WORKFLOW_SEED_PROVENANCE =
  'Explicit synthetic development workflow fixture; never inferred from environment or host.';
export const SYNTHETIC_AWAITING_APPLICANT_SEED_KEY = 'case:applicant-awaiting';
export const DEFAULT_SYNTHETIC_UPLOAD_CLEANUP_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_CLEANUP_MS = 60 * 60 * 1000;
const MAX_CLEANUP_MS = 30 * 24 * 60 * 60 * 1000;

let agencyProfiles;
function profiles() {
  if (!agencyProfiles) {
    agencyProfiles = JSON.parse(readFileSync(new URL('../../config/iee-agency-profiles.json', import.meta.url), 'utf8')).profiles;
  }
  return agencyProfiles;
}

export function configuredAgencyEnvironment(agencyId) {
  return profiles().find((profile) => profile.agencyId === agencyId)?.environment ?? null;
}

export function validateSyntheticUploadCleanupLifetime(value) {
  if (!Number.isSafeInteger(value) || value < MIN_CLEANUP_MS || value > MAX_CLEANUP_MS || value % 60000 !== 0) {
    throw new TypeError(`Synthetic upload cleanup lifetime must be a whole minute from ${MIN_CLEANUP_MS} to ${MAX_CLEANUP_MS} milliseconds.`);
  }
  return value;
}

// A matching ID alone is not provenance. Require the hydrator's exact agency,
// version, seeded applicant key, immutable provenance marker, and synthetic bit.
export function isRegisteredSyntheticApplicantCase(db, agencyId, caseRow) {
  if (!db || !caseRow || caseRow.is_synthetic !== 1 || !Number.isSafeInteger(caseRow.id) || !agencyId) return false;
  const columns = db.prepare("SELECT name FROM pragma_table_info('synthetic_workflow_seed_registry')").all();
  if (!columns.some((column) => column.name === 'provenance')) return false;
  return Boolean(db.prepare(`SELECT 1 FROM synthetic_workflow_seed_registry
    WHERE agency_id=? AND seed_version=? AND entity_key=? AND entity_id=? AND provenance=?`)
    .get(agencyId, SYNTHETIC_WORKFLOW_SEED_VERSION, SYNTHETIC_AWAITING_APPLICANT_SEED_KEY,
      String(caseRow.id), SYNTHETIC_WORKFLOW_SEED_PROVENANCE));
}

export function syntheticFixtureCleanupAllowed({ db, agencyId, caseRow, environment, nodeEnvironment = process.env.NODE_ENV }) {
  return nodeEnvironment !== 'production' && environment === 'synthetic'
    && isRegisteredSyntheticApplicantCase(db, agencyId, caseRow);
}

export function syntheticFixtureExpiry(uploadedAt, lifetimeMs) {
  const start = new Date(uploadedAt);
  if (Number.isNaN(start.valueOf())) throw new TypeError('A valid upload time is required for fixture cleanup.');
  return new Date(start.valueOf() + validateSyntheticUploadCleanupLifetime(lifetimeMs)).toISOString();
}
