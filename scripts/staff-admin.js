// Manage staff accounts from this computer. It opens the same data folder the server uses, so run it on the machine that holds it.
//   node scripts/staff-admin.js list
//   node scripts/staff-admin.js add USERNAME "Display Name" caseworker|admin   privately prompts for a temporary password
//   node scripts/staff-admin.js reset USERNAME_OR_ID                           privately prompts for a new temporary password
//   node scripts/staff-admin.js disable USERNAME_OR_ID | enable USERNAME_OR_ID
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { AppError } from '../src/errors.js';
import { listAgencyProfiles } from '../src/eligibility/agencyProfile.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';
import { PrivateTerminalPromptError, readHiddenLine } from './privateTerminalPrompt.js';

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
      'Run this command directly in a private interactive Shell; piped, redirected, and automated access is refused.');
  }
}
function usernameFor(identifier) {
  const value = String(identifier ?? '').trim();
  const idMatch = /^id:([1-9]\d{0,9})$/.exec(value);
  if (!idMatch) return value;
  const user = staff.listUsers().find((item) => String(item.id) === idMatch[1]);
  if (!user) throw new AppError(404, 'user_not_found', 'No such staff account.');
  return user.username;
}
async function temporaryPassword(username) {
  const password = await readHiddenLine('Temporary password (input is hidden): ');
  const confirmation = await readHiddenLine('Confirm temporary password: ');
  if (password !== confirmation) {
    throw new AppError(400, 'password_mismatch', 'The passwords do not match. No account changes were made.');
  }
  return password;
}
try {
  if (command === 'list') {
    requirePrivateTerminal();
    for (const user of staff.listUsers()) {
      console.log(`Account id:${user.id}\t${user.isOwner ? 'owner' : user.role}${user.disabled ? '\t(disabled)' : ''}${user.mustChangePassword ? '\t(must change password)' : ''}`);
    }
  } else if (command === 'setup-owner' && args.length === 1) {
    requirePrivateTerminal();
    const result = staff.issueOwnerSetup(actor);
    console.log(`Owner setup for agency ${agencyId}. Open /setup.html on that agency's site.`);
    console.log(`Setup code (private, shown once): ${result.code}`);
    console.log(`Expires: ${result.expiresAt}. A new code replaces the previous one. Do not share it or put it in a URL.`);
  } else if (command === 'assign-owner' && username && args.length === 2) {
    requirePrivateTerminal();
    staff.assignOwner(usernameFor(username), actor);
    console.log(`Existing administrator account is now the owner for agency ${agencyId}. Its password and records were not changed.`);
  } else if (command === 'issue-staff-link' && username && args.length === 2) {
    throw new AppError(409, 'use_staff_management', 'Staff identity links are delivered through Agency staff invitations. Use the staff-management screen and the recipient’s verified work email.');
  } else if (command === 'add' && username && displayName && role) {
    if (process.env.CLERK_SECRET_KEY) {
      throw new AppError(409, 'use_staff_management', 'Clerk-managed staff accounts must be created from Agency staff so the one-time invitation can be emailed securely.');
    }
    requirePrivateTerminal();
    const password = await temporaryPassword(username);
    staff.createUser({ username, displayName, role, password }, actor, { requirePasswordChange: true });
    console.log('Account created. Share the temporary password through a separate secure channel; it must be changed at first sign-in.');
  } else if (command === 'reset' && username) {
    if (process.env.CLERK_SECRET_KEY) throw new AppError(409, 'use_clerk', 'Clerk manages staff passwords. Use Clerk password recovery; invite staff from the Agency staff screen.');
    requirePrivateTerminal();
    const target = usernameFor(username);
    const password = await temporaryPassword(target);
    staff.resetPassword(target, actor, password);
    console.log('Temporary password updated. It must be changed at the next sign-in.');
  } else if ((command === 'disable' || command === 'enable') && username) {
    requirePrivateTerminal();
    staff.setDisabled(usernameFor(username), command === 'disable', actor);
    console.log(`Account access ${command === 'disable' ? 'disabled' : 'enabled'}.`);
  } else {
    console.error('Use: setup-owner | assign-owner USERNAME_OR_ID | list | add USERNAME "Display Name" caseworker|admin | reset USERNAME_OR_ID | disable USERNAME_OR_ID | enable USERNAME_OR_ID [--agency AGENCY_ID]');
    process.exitCode = 1;
  }
} catch (error) {
  if (!(error instanceof AppError) && !(error instanceof PrivateTerminalPromptError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
