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
const runtimeConfig = JSON.parse(readFileSync(join(root, 'config', 'agency-runtime.json'), 'utf8'));
const args = process.argv.slice(2);
const agencyFlag = args.indexOf('--agency');
if (agencyFlag !== -1 && (args.indexOf('--agency', agencyFlag + 1) !== -1 || !args[agencyFlag + 1])) {
  console.error('Use --agency AGENCY_ID once, with a configured agency ID.');
  process.exit(1);
}
const cliAgencyId = agencyFlag === -1 ? undefined : args[agencyFlag + 1];
const agencyId = cliAgencyId ?? process.env.APP_AGENCY_ID ?? runtimeConfig.defaultAgencyId;
if (cliAgencyId && process.env.APP_AGENCY_ID && cliAgencyId !== process.env.APP_AGENCY_ID) {
  console.error('--agency and APP_AGENCY_ID select different agencies.');
  process.exit(1);
}
if (!profiles.some((profile) => profile.agencyId === agencyId)
  || !profiles.some((profile) => profile.agencyId === profileConfig.legacyDataAgencyId)) {
  console.error('Choose an agency ID from the configured agency profiles.');
  process.exit(1);
}
if (!runtimeConfig.agencies.some((agency) => agency.agencyId === agencyId)) {
  console.error('Choose an agency ID from config/agency-runtime.json.');
  process.exit(1);
}
const dataDirectory = agencyDataDirectory(baseDataDirectory, agencyId, profileConfig.legacyDataAgencyId);
mkdirSync(dataDirectory, { recursive: true });
if (agencyFlag !== -1) args.splice(agencyFlag, 2);
const [command, username, displayName, role] = args;
const actor = 'staff-admin script';

const db = openDatabase(join(dataDirectory, 'app.db'));
const staff = createStaffAuth({ db });
function requirePrivateTerminal() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new AppError(409, 'interactive_terminal_required',
      'This command displays staff identifiers or one-time credentials. Run it directly in a private interactive Shell, not from a pipe, redirect, or automation log.');
  }
}
try {
  if (command === 'list') {
    requirePrivateTerminal();
    for (const user of staff.listUsers()) console.log(`${user.username}\t${user.isOwner ? 'owner' : user.role}\t${user.displayName}${user.disabled ? '\t(disabled)' : ''}${user.mustChangePassword ? '\t(must change password)' : ''}`);
  } else if (command === 'setup-owner' && args.length === 1) {
    requirePrivateTerminal();
    const result = staff.issueOwnerSetup(actor);
    console.log(`Owner setup for agency ${agencyId}. Open /setup.html on that agency's site.`);
    console.log(`Setup code (private, shown once): ${result.code}`);
    console.log(`Expires: ${result.expiresAt}. A new code replaces the previous one. Do not share it or put it in a URL.`);
  } else if (command === 'assign-owner' && username && args.length === 2) {
    requirePrivateTerminal();
    const { user } = staff.assignOwner(username, actor);
    console.log(`Existing administrator ${user.username} is now the owner for agency ${agencyId}. Its password and records were not changed.`);
  } else if (command === 'issue-staff-link' && username && args.length === 2) {
    requirePrivateTerminal();
    const result = staff.issueClerkLink(username, actor);
    console.log(`Private Clerk account link code for agency ${agencyId}, shown once: ${result.code}`);
    console.log(`Expires: ${result.expiresAt}. The intended staff member must sign in with Clerk, then enter it at /staff-access. Do not share it with anyone else.`);
  } else if (command === 'add' && username && displayName && role) {
    requirePrivateTerminal();
    const { user, temporaryPassword } = staff.createUser({ username, displayName, role }, actor);
    if (process.env.CLERK_SECRET_KEY) {
      const link = staff.issueClerkLink(user.username, actor);
      console.log(`Made ${user.username} (${user.role}). Private Clerk link code, shown once: ${link.code}`);
      console.log(`Expires: ${link.expiresAt}. After identity verification, deliver privately for use at /staff-access.`);
    } else {
      console.log(`Made ${user.username} (${user.role}). Temporary password, shown once: ${temporaryPassword}`);
    }
  } else if (command === 'reset' && username) {
    if (process.env.CLERK_SECRET_KEY) throw new AppError(409, 'use_clerk', 'Clerk manages staff passwords. Use Clerk password recovery; to connect an existing agency account, use issue-staff-link USERNAME.');
    requirePrivateTerminal();
    const result = staff.resetPassword(username, actor);
    console.log(`New temporary password for ${result.username}, shown once: ${result.temporaryPassword}`);
  } else if ((command === 'disable' || command === 'enable') && username) {
    requirePrivateTerminal();
    staff.setDisabled(username, command === 'disable', actor);
    console.log(`${username} is ${command}d.`);
  } else {
    console.error('Use: setup-owner | assign-owner USERNAME | issue-staff-link USERNAME | list | add USERNAME "Display Name" caseworker|admin | disable USERNAME | enable USERNAME [--agency AGENCY_ID]');
    process.exitCode = 1;
  }
} catch (error) {
  if (!(error instanceof AppError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
