import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clerkClient } from '@clerk/express';
import { openDatabase } from '../src/database/openDatabase.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';
import { checkAbawdRules } from '../src/partners/abawdRules.js';
import { assignDevelopmentProgramAccess } from '../src/seed/developmentProgramAssignments.js';
import {
  assertDevelopmentProvisioning, DEVELOPMENT_ACCOUNT_ROLES, DEVELOPMENT_RESIDENTS,
  developmentAccount, developmentResidentAccount, linkDevelopmentResidents,
  provisionDevelopmentAccounts, provisionDevelopmentResidents,
} from '../src/seed/developmentAccounts.js';
import { hydrateSyntheticWorkflows } from '../src/seed/hydrateSyntheticWorkflows.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const profiles = json('config/iee-agency-profiles.json');
const configured = json('config/agency-runtime.json');
const data = resolve(process.env.DATA_DIRECTORY ?? join(root, 'data'));
const args = process.argv.slice(2);
const command = args.shift() ?? 'hydrate';
const agencyIndex = args.indexOf('--agency');
const agencyId = agencyIndex === -1 ? null : args[agencyIndex + 1];
if (agencyIndex !== -1) args.splice(agencyIndex, 2);

try {
  if (!['hydrate', 'credentials'].includes(command) || args.length
    || (agencyIndex !== -1 && !agencyId)) {
    throw new Error('Use: hydrate-development.mjs hydrate|credentials [--agency AGENCY_ID]');
  }
  assertDevelopmentProvisioning();
  const agencies = profiles.profiles.filter((profile) => profile.environment === 'synthetic'
    && configured.agencies.some((agency) => agency.agencyId === profile.agencyId)
    && (!agencyId || agencyId === profile.agencyId));
  if (!agencies.length) throw new Error('Choose an existing synthetic agency.');
  if (command === 'credentials' && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    throw new Error('Show credentials only in your private interactive Shell, never an automation log or redirected output.');
  }
  const rules = checkAbawdRules(json('rules/abawd/abawd-pl119-21.json'));
  for (const agency of agencies) {
    const directory = join(data, 'development', agency.agencyId);
    if (command === 'credentials') {
      console.log(`\n${agency.displayName}\nShared preview: select this agency; use normal Clerk staff sign-in.`);
      for (const role of DEVELOPMENT_ACCOUNT_ROLES) {
        const account = developmentAccount(agency.agencyId, role.kind);
        const identities = await clerkClient.users.getUserList({ externalId: [account.externalId], limit: 1 });
        if (!identities.data[0]) throw new Error('Run development:hydrate before requesting development credentials.');
        const marker = identities.data[0].privateMetadata?.jawnDevelopment;
        if (marker?.agencyId !== agency.agencyId || marker?.kind !== role.kind) {
          throw new Error('Only a verified synthetic development identity can receive an operator sign-in code.');
        }
        const code = await clerkClient.signInTokens.createSignInToken({
          userId: identities.data[0].id, expiresInSeconds: 300,
        });
        console.log(`${role.kind}\n  One-time Clerk sign-in code (5 minutes): ${code.token}`);
      }
      for (const role of DEVELOPMENT_RESIDENTS) {
        const account = developmentResidentAccount(agency.agencyId, role.kind);
        const identities = await clerkClient.users.getUserList({ externalId: [account.externalId], limit: 1 });
        if (!identities.data[0]) throw new Error('Run development:hydrate before requesting resident sign-in codes.');
        const marker = identities.data[0].privateMetadata?.jawnDevelopmentResident;
        if (marker?.agencyId !== agency.agencyId || marker?.kind !== role.kind) {
          throw new Error('Only a verified synthetic resident identity can receive a sign-in code.');
        }
        const code = await clerkClient.signInTokens.createSignInToken({
          userId: identities.data[0].id, expiresInSeconds: 300,
        });
        console.log(`${role.kind}\n  One-time Clerk sign-in code (5 minutes): ${code.token}`);
      }
      console.log(`Applicant/person access and partner key files: ${directory}`);
      continue;
    }
    const agencyDirectory = agencyDataDirectory(data, agency.agencyId, profiles.legacyDataAgencyId);
    mkdirSync(agencyDirectory, { recursive: true });
    const db = openDatabase(join(agencyDirectory, 'app.db'));
    try {
      const accounts = await provisionDevelopmentAccounts({
        db, agencyId: agency.agencyId, clerk: clerkClient, secret: process.env.SESSION_SECRET,
      });
      const residentIdentities = await provisionDevelopmentResidents({
        clerk: clerkClient, secret: process.env.SESSION_SECRET, agencyId: agency.agencyId,
      });
      const workflows = await hydrateSyntheticWorkflows({ db, agencyId: agency.agencyId, rules, directory });
      const programCodes = [
        ...(agency.programs?.SNAP?.enabled ? ['SNAP'] : []),
        ...(workflows.identifiers.programCase?.programCode
          ? [workflows.identifiers.programCase.programCode]
          : []),
      ];
      const programAssignments = assignDevelopmentProgramAccess({
        db, agencyId: agency.agencyId, programCodes,
      });
      const credentials = JSON.parse(readFileSync(workflows.operatorCredentialPaths.applicantAndPersonCodes, 'utf8'));
      const residents = linkDevelopmentResidents({
        db, agency, residents: residentIdentities, credentials,
        credentialsPath: workflows.operatorCredentialPaths.applicantAndPersonCodes,
      });
      const workflowSummary = Object.fromEntries(
        Object.entries(workflows).filter(([key]) => key !== 'operatorCredentialPaths'),
      );
      console.log(JSON.stringify({
        agencyId: agency.agencyId, staffAccounts: accounts.length, residentAccounts: residents.length,
        workflows: workflowSummary, programAssignments, platformOwner: 'existing owner preserved',
      }));
    } finally { db.close(); }
  }
  console.log('Development accounts are agency-bound. Platform ownership was not changed. No messages or official applications were sent.');
} catch (error) {
  // Clerk errors can contain identity payloads; never serialize the SDK error.
  console.error(JSON.stringify({
    event: 'development.hydration.failed',
    code: error?.errors?.[0]?.code ?? error?.code ?? 'development_hydration_failed',
    message: error?.errors ? 'The identity provider rejected development account provisioning.' : error.message,
  }));
  process.exitCode = 1;
}
