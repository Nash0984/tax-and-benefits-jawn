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

const options = { agencyName: '[AGENCY NAME]', caseworkerName: '[CASEWORKER NAME]', helpPhone: '[PHONE NUMBER]', ...readJsonFile('agency-options.json') };
const ruleSets = loadRuleSets(join(root, 'rules'));
const ieeProfileConfig = readJsonFile('config', 'iee-agency-profiles.json');
const ieeAdapterRegistry = createIeeAdapterRegistry({
  profiles: ieeProfileConfig.profiles,
  adapters: [createSyntheticSnapAdapter()],
  ruleSetIdsByProgram: {
    SNAP: ruleSets.filter((ruleSet) => ruleSet.program === 'SNAP').map(({ id, stateCodes }) => ({ id, stateCodes })),
    MEDICAID: [],
  },
});
const db = openDatabase(join(dataDirectory, 'app.db'));
const added = seedSampleCases(db, readJsonFile('sample', 'cases.json'));

// A new data folder has no staff accounts. Make the first admin with a temporary password, shown once below.
const staffAuth = createStaffAuth({ db });
const firstAdmin = staffAuth.countUsers() === 0 ? staffAuth.createUser({ username: 'admin', displayName: 'Administrator', role: 'admin' }, 'startup') : null;

const server = createServer({
  db,
  ruleSets,
  abawdRules: checkAbawdRules(readJsonFile('rules', 'abawd', 'abawd-pl119-21.json')),
  partnerApiSpec: readJsonFile('spec', 'abawd-partner-api.openapi.json'),
  options,
  employerRecords: createEmployerRecordSource(readJsonFile('sample', 'employer-records.json')),
  documentStore: createDocumentStore(join(dataDirectory, 'uploads')),
  publicDirectory: join(root, 'public'),
  allowedHostnames: previewHostname ? [previewHostname] : [],
  preview: Boolean(previewHostname),
});

server.listen(port, host, () => {
  const audit = verifyAuditLog(db);
  console.log(`Income verification tool is running.`);
  console.log(`  Caseworker page: http://localhost:${port}/caseworker.html`);
  console.log(`  Applicant page:  http://localhost:${port}/apply.html`);
  console.log(`  Staff sign in:   http://localhost:${port}/signin.html`);
  console.log(`  Data folder:     ${dataDirectory}`);
  if (firstAdmin) {
    console.log('');
    console.log('  Admin account created. In your private Shell, run:');
    console.log('    node scripts/staff-admin.js reset admin');
    console.log('  Use the temporary password there, then choose a new password at sign-in.');
    console.log('  Add staff with: node scripts/staff-admin.js add USERNAME "Display Name" caseworker');
    console.log('');
  }
  if (added > 0) console.log(`  Loaded ${added} sample cases.`);
  console.log(`  IEE adapter config: ${ieeAdapterRegistry.agencyProfiles.length} synthetic profiles; no live connections.`);
  console.log(`  Audit log:       ${audit.ok ? `${audit.checked} entries, chain intact` : `BROKEN at entry ${audit.firstBadSequence}`}`);
  console.log('Press Ctrl+C to stop.');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
