import { readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyAuditLog } from './audit/auditLog.js';
import { loadRuleSets } from './calculation/snapRules.js';
import { checkAbawdRules } from './partners/abawdRules.js';
import { openDatabase } from './database/openDatabase.js';
import { createDocumentStore } from './documents/documentStore.js';
import { createEmployerRecordSource } from './income/employerRecordSource.js';
import { seedSampleCases } from './seed/seedSampleCases.js';
import { createServer } from './server/createServer.js';
import { createStaffAuth } from './auth/staffAuth.js';
import { createIeeAdapterRegistry } from './iee/adapterRegistry.js';
import { createSyntheticSnapAdapter } from './iee/syntheticSnapAdapter.js';
import { listAgencyProfiles } from './iee/agencyProfile.js';
import { agencyDataDirectory } from './tenancy/agencyStorage.js';
import { createAgencyRouter } from './server/agencyRouter.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJsonFile = (...parts) => JSON.parse(readFileSync(join(root, ...parts), 'utf8'));

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const previewHostname = process.env.REPLIT_DEV_DOMAIN;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT must be a number from 1 to 65535.');
  process.exit(1);
}
const dataDirectory = resolve(process.env.DATA_DIRECTORY ?? join(root, 'data'));
mkdirSync(dataDirectory, { recursive: true });

const baseOptions = { agencyName: '[AGENCY NAME]', caseworkerName: '[CASEWORKER NAME]', helpPhone: '[PHONE NUMBER]', ...readJsonFile('agency-options.json') };
const ruleSets = loadRuleSets(join(root, 'rules'));
const ieeProfileConfig = readJsonFile('config', 'iee-agency-profiles.json');
const agencyProfiles = listAgencyProfiles(ieeProfileConfig.profiles);
const profilesById = new Map(agencyProfiles.map((profile) => [profile.agencyId, profile]));
const defaultAgencyId = process.env.APP_DEFAULT_AGENCY_ID ?? ieeProfileConfig.defaultAgencyId;
const legacyDataAgencyId = ieeProfileConfig.legacyDataAgencyId;
if (!profilesById.has(defaultAgencyId) || !profilesById.has(legacyDataAgencyId)) {
  throw new Error('The default and legacy-storage agency IDs must match configured agency profiles.');
}
const ieeAdapterRegistry = createIeeAdapterRegistry({
  profiles: agencyProfiles,
  adapters: [createSyntheticSnapAdapter()],
  ruleSetIdsByProgram: {
    SNAP: ruleSets.filter((ruleSet) => ruleSet.program === 'SNAP').map(({ id, stateCodes }) => ({ id, stateCodes })),
    MEDICAID: [],
  },
});
const aliases = { localhost: defaultAgencyId, '127.0.0.1': defaultAgencyId };
if (previewHostname) aliases[previewHostname] = defaultAgencyId;
const tenants = agencyProfiles.map((profile) => {
  const tenantDataDirectory = agencyDataDirectory(dataDirectory, profile.agencyId, legacyDataAgencyId);
  mkdirSync(tenantDataDirectory, { recursive: true });
  const db = openDatabase(join(tenantDataDirectory, 'app.db'));
  const added = seedSampleCases(db, readJsonFile('sample', 'cases.json'));

  // Every agency database has its own staff account and session store.
  const staffAuth = createStaffAuth({ db });
  const firstAdmin = staffAuth.countUsers() === 0
    ? staffAuth.createUser({ username: 'admin', displayName: 'Administrator', role: 'admin' }, 'startup')
    : null;
  const tenantAliases = Object.keys(aliases).filter((hostname) => aliases[hostname] === profile.agencyId);
  const server = createServer({
    db,
    ruleSets,
    abawdRules: checkAbawdRules(readJsonFile('rules', 'abawd', 'abawd-pl119-21.json')),
    partnerApiSpec: readJsonFile('spec', 'abawd-partner-api.openapi.json'),
    options: {
      ...baseOptions,
      agencyId: profile.agencyId,
      agencyName: profile.displayName,
      branding: profile.branding,
    },
    employerRecords: createEmployerRecordSource(readJsonFile('sample', 'employer-records.json')),
    documentStore: createDocumentStore(join(tenantDataDirectory, 'uploads')),
    publicDirectory: join(root, 'public'),
    allowedHostnames: [...profile.hostnames, ...tenantAliases],
    preview: Boolean(previewHostname),
  });
  return { agencyId: profile.agencyId, hostnames: profile.hostnames, server, db, dataDirectory: tenantDataDirectory, added, firstAdmin };
});
const server = createAgencyRouter({ tenants, aliases });

server.listen(port, host, () => {
  console.log(`Income verification tool is running.`);
  console.log(`  Caseworker page: http://localhost:${port}/caseworker.html`);
  console.log(`  Applicant page:  http://localhost:${port}/apply.html`);
  console.log(`  Staff sign in:   http://localhost:${port}/signin.html`);
  console.log(`  Tenant data:     ${tenants.length} isolated agency stores under ${dataDirectory}`);
  for (const tenant of tenants) {
    if (tenant.added > 0) console.log(`  Agency ${tenant.agencyId}: loaded ${tenant.added} synthetic cases.`);
    const audit = verifyAuditLog(tenant.db);
    console.log(`  Agency ${tenant.agencyId} audit: ${audit.ok ? `${audit.checked} entries, chain intact` : `BROKEN at entry ${audit.firstBadSequence}`}`);
    if (tenant.firstAdmin) {
      console.log(`  First admin created for ${tenant.agencyId}. In a private Shell, run:`);
      console.log(`    APP_AGENCY_ID=${tenant.agencyId} node scripts/staff-admin.js reset admin`);
      console.log('  Use that temporary password there, then choose a new password at sign-in.');
    }
  }
  console.log(`  IEE adapter config: ${ieeAdapterRegistry.agencyProfiles.length} synthetic profiles; no live connections.`);
  console.log('Press Ctrl+C to stop.');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      for (const tenant of tenants) tenant.db.close();
      process.exit(0);
    });
  });
}
