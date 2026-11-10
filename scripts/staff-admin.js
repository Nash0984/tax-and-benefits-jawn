// Manage staff accounts from this computer. It opens the same data folder the server uses, so run it on the machine that holds it.
//   node scripts/staff-admin.js list
//   node scripts/staff-admin.js add USERNAME "Display Name" caseworker|admin   makes a temporary password and prints it once
//   node scripts/staff-admin.js reset USERNAME                                 makes a new temporary password and ends that person's sessions
//   node scripts/staff-admin.js disable USERNAME | enable USERNAME
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { AppError } from '../src/errors.js';
import { listAgencyProfiles } from '../src/iee/agencyProfile.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const baseDataDirectory = resolve(process.env.DATA_DIRECTORY ?? join(root, 'data'));
const profileConfig = JSON.parse(readFileSync(join(root, 'config', 'iee-agency-profiles.json'), 'utf8'));
const profiles = listAgencyProfiles(profileConfig.profiles);
const agencyId = process.env.APP_AGENCY_ID ?? profileConfig.defaultAgencyId;
if (!profiles.some((profile) => profile.agencyId === agencyId)
  || !profiles.some((profile) => profile.agencyId === profileConfig.legacyDataAgencyId)) {
  console.error('APP_AGENCY_ID must name a configured agency.');
  process.exit(1);
}
const dataDirectory = agencyDataDirectory(baseDataDirectory, agencyId, profileConfig.legacyDataAgencyId);
mkdirSync(dataDirectory, { recursive: true });
const [command, username, displayName, role] = process.argv.slice(2);
const actor = 'staff-admin script';

const db = openDatabase(join(dataDirectory, 'app.db'));
const staff = createStaffAuth({ db });
try {
  if (command === 'list') {
    for (const user of staff.listUsers()) console.log(`${user.username}\t${user.role}\t${user.displayName}${user.disabled ? '\t(disabled)' : ''}${user.mustChangePassword ? '\t(must change password)' : ''}`);
  } else if (command === 'add' && username && displayName && role) {
    const { user, temporaryPassword } = staff.createUser({ username, displayName, role }, actor);
    console.log(`Made ${user.username} (${user.role}). Temporary password, shown once: ${temporaryPassword}`);
  } else if (command === 'reset' && username) {
    const result = staff.resetPassword(username, actor);
    console.log(`New temporary password for ${result.username}, shown once: ${result.temporaryPassword}`);
  } else if ((command === 'disable' || command === 'enable') && username) {
    staff.setDisabled(username, command === 'disable', actor);
    console.log(`${username} is ${command}d.`);
  } else {
    console.error('Use: list | add USERNAME "Display Name" caseworker|admin | reset USERNAME | disable USERNAME | enable USERNAME');
    process.exitCode = 1;
  }
} catch (error) {
  if (!(error instanceof AppError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
