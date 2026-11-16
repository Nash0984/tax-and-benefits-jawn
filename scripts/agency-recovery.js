// Stop the application before either command so database records and uploads form one recovery point.
//   node scripts/agency-recovery.js backup --agency synthetic-demo --output /secure/backups/synthetic-demo-2026-11-10
//   node scripts/agency-recovery.js restore --agency synthetic-demo --from /secure/backups/synthetic-demo-2026-11-10
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listAgencyProfiles } from '../src/eligibility/agencyProfile.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';
import { createAgencyBackup, restoreAgencyBackup } from '../src/tenancy/agencyRecovery.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDirectory = resolve(process.env.DATA_DIRECTORY ?? join(root, 'data'));
const profileConfig = JSON.parse(readFileSync(join(root, 'config', 'iee-agency-profiles.json'), 'utf8'));
const profiles = listAgencyProfiles(profileConfig.profiles);
const runtimeConfig = JSON.parse(readFileSync(join(root, 'config', 'agency-runtime.json'), 'utf8'));
const [command, ...args] = process.argv.slice(2);

function option(name) {
  const index = args.indexOf(name);
  if (index === -1 || args.indexOf(name, index + 1) !== -1 || !args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error(`Provide ${name} once with a value.`);
  }
  return args[index + 1];
}

try {
  const agencyId = option('--agency');
  const knownAgencyIds = new Set([
    ...profiles.map((profile) => profile.agencyId),
    ...runtimeConfig.agencies.map((agency) => agency.agencyId),
  ]);
  if (!knownAgencyIds.has(agencyId)
    || !profiles.some((profile) => profile.agencyId === profileConfig.legacyDataAgencyId)
    || !runtimeConfig.agencies.some((agency) => agency.agencyId === agencyId)) {
    throw new Error('Choose an agency ID from config/agency-runtime.json.');
  }
  const store = agencyDataDirectory(dataDirectory, agencyId, profileConfig.legacyDataAgencyId);
  mkdirSync(store, { recursive: true });
  let result;
  if (command === 'backup' && args.includes('--output')) {
    result = createAgencyBackup({
      dataDirectory,
      agencyId,
      legacyDataAgencyId: profileConfig.legacyDataAgencyId,
      backupDirectory: option('--output'),
    });
    console.log(`Created recovery unit for ${agencyId} at ${result.backupDirectory} (${result.fileCount} files).`);
  } else if (command === 'restore' && args.includes('--from')) {
    result = restoreAgencyBackup({
      dataDirectory,
      agencyId,
      legacyDataAgencyId: profileConfig.legacyDataAgencyId,
      backupDirectory: option('--from'),
    });
    console.log(`Restored ${agencyId} only (${result.restoredFiles} files).`);
  } else {
    throw new Error('Use: backup --agency AGENCY_ID --output DIRECTORY | restore --agency AGENCY_ID --from DIRECTORY');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
