import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { openDatabase } from '../../src/database/openDatabase.js';
import { agencyDataDirectory } from '../../src/tenancy/agencyStorage.js';
import { acquireDevelopmentBrowserCase } from '../../src/seed/developmentBrowserCase.js';
import { assertDevelopmentProvisioning } from '../../src/seed/developmentAccounts.js';

export function developmentBrowserCase(agencyId, purpose = 'information') {
  assertDevelopmentProvisioning();
  const profiles = JSON.parse(readFileSync(new URL('../../config/iee-agency-profiles.json', import.meta.url), 'utf8'));
  const runtime = JSON.parse(readFileSync(new URL('../../config/agency-runtime.json', import.meta.url), 'utf8'));
  // Validate before deriving a path or opening a store.
  if (!profiles.profiles.some((item) => item.agencyId === agencyId && item.environment === 'synthetic')
    || !runtime.agencies.some((item) => item.agencyId === agencyId)) {
    throw new Error('A registered synthetic agency is required.');
  }
  const directory = agencyDataDirectory(resolve(process.env.DATA_DIRECTORY ?? 'data'), agencyId, profiles.legacyDataAgencyId);
  const db = openDatabase(join(directory, 'app.db'));
  try { return acquireDevelopmentBrowserCase({ db, agencyId, purpose }); }
  finally { db.close(); }
}
