import { join } from 'node:path';

const AGENCY_ID = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

export function agencyDataDirectory(baseDirectory, agencyId, legacyDataAgencyId) {
  if (typeof agencyId !== 'string' || !AGENCY_ID.test(agencyId)
    || typeof legacyDataAgencyId !== 'string' || !AGENCY_ID.test(legacyDataAgencyId)) {
    throw new TypeError('A validated agency ID is required for agency storage.');
  }
  // Keep the existing development database attached to its original synthetic tenant.
  return agencyId === legacyDataAgencyId ? baseDirectory : join(baseDirectory, 'agencies', agencyId);
}
