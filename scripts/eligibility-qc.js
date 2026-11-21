import { execFile } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openDatabase } from '../src/database/openDatabase.js';
import { createQcCorrectionService } from '../src/eligibility/qcCorrectionService.js';
import { readQcPlatformRelease } from '../src/eligibility/qcPlatformReleaseAdapter.js';
import { qcReference, qcUuid } from '../src/eligibility/releasedSnapFinding.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';
import { AppError } from '../src/errors.js';

// Query the configured, agency-scoped libpq service; no connection strings or
// credentials on the command line. Never forward source rows or stderr to logs.
async function readRelease(service, scope) {
  if (!qcReference.test(service)) throw new AppError(400, 'invalid_qc_service', 'Choose a configured libpq service name.');
  const names = ['source_agency', 'source_case', 'release_id', 'source_case_number'];
  return readQcPlatformRelease({ ...scope, query: async (statement, params) => {
    const sql = statement.replace(/\$([1-4])/g, (_match, n) => `:'${names[Number(n) - 1]}'`);
    const input = `BEGIN READ ONLY;\nSET LOCAL statement_timeout='10s';\nSELECT row_to_json(finding) FROM (${sql}) AS finding;\nCOMMIT;\n`;
    try {
      const args = ['-X', '-w', '-qAt', '-f', '-', '-v', 'ON_ERROR_STOP=1',
        ...names.flatMap((name, i) => ['-v', `${name}=${params[i]}`])];
      const { stdout } = await new Promise((resolveCall, rejectCall) => {
        const child = execFile('psql', args, {
          env: { ...process.env, PGSERVICE: service, PGCONNECT_TIMEOUT: '5' },
          timeout: 16000, maxBuffer: 64 * 1024,
        }, (error, stdout) => error ? rejectCall(error) : resolveCall({ stdout }));
        child.stdin.on('error', rejectCall);
        child.stdin.end(input);
      });
      return { rows: stdout.trim() ? stdout.trim().split('\n').map((line) => JSON.parse(line)) : [] };
    } catch {
      throw new AppError(503, 'qc_source_unavailable', 'Could not read the QC release. Check the scoped read-only libpq service, source schema and connectivity.');
    }
  } });
}

const required = {
  'bind-source': ['agency', 'service', 'source-agency'],
  grant: ['agency', 'staff'],
  revoke: ['agency', 'staff'],
  transfer: ['agency', 'staff', 'correction'],
  import: ['agency', 'staff', 'case', 'source-case', 'source-case-number', 'release'],
};
const root = fileURLToPath(new URL('../', import.meta.url));
const json = (name) => JSON.parse(readFileSync(join(root, 'config', name), 'utf8'));
let db;
try {
  const options = [...new Set(Object.values(required).flat())].map((name) => [name, { type: 'string' }]);
  const { values, positionals } = parseArgs({ options: Object.fromEntries(options), allowPositionals: true });
  const [command] = positionals;
  const fields = Object.hasOwn(required, command) ? required[command] : null;
  if (positionals.length !== 1 || !fields || Object.keys(values).length !== fields.length
    || fields.some((name) => !values[name])) {
    throw new AppError(400, 'invalid_qc_command', 'See docs/eligibility-qc-corrections.md for commands and required options.');
  }
  const config = json('iee-agency-profiles.json');
  const profile = config.profiles.find((value) => value.agencyId === values.agency);
  if (!profile?.programs.SNAP.enabled || !json('agency-runtime.json').agencies.some((entry) => entry.agencyId === values.agency)) {
    throw new AppError(400, 'qc_snap_unavailable', 'Choose a configured agency with SNAP enabled.');
  }
  if ((values.staff && !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(values.staff))
    || (values.case && !qcUuid.test(values.case)) || (values.correction && !qcUuid.test(values.correction))) {
    throw new AppError(400, 'invalid_qc_target', 'Use the agency username and the full eligibility case or correction identifier.');
  }
  const location = join(agencyDataDirectory(resolve(process.env.DATA_DIRECTORY ?? join(root, 'data')),
    values.agency, config.legacyDataAgencyId), 'app.db');
  if (!statSync(location, { throwIfNoEntry: false })?.isFile()) {
    throw new AppError(404, 'qc_agency_store_missing', 'The selected agency store does not exist.');
  }
  db = openDatabase(location);
  const staff = values.staff && db.prepare('SELECT id FROM staff_users WHERE username=? AND platform_owner_id IS NULL').get(values.staff);
  if (values.staff && !staff) throw new AppError(404, 'qc_staff_not_found', 'No agency staff account matches that username.');
  const service = createQcCorrectionService({ db, agencyId: values.agency, stateCode: profile.stateCode, enabled: true });
  if (command === 'bind-source') {
    const bound = service.bindSource({ source: 'qc_platform', sourceAgency: values['source-agency'], serviceAlias: values.service });
    console.log(bound ? 'QC source bound to this eligibility agency.' : 'This QC source was already bound.');
  } else if (command === 'grant' || command === 'revoke') {
    const changed = service.changeSupervisorGrant(staff.id, command === 'grant');
    console.log(changed ? 'Eligibility supervisor access updated.' : 'Eligibility supervisor access was already set.');
  } else if (command === 'transfer') {
    const changed = service.transfer(values.correction, staff.id);
    console.log(changed ? 'The correction was transferred.' : 'The supervisor was already assigned.');
  } else {
    const binding = service.sourceFor('qc_platform');
    if (!binding) throw new AppError(409, 'qc_source_not_bound', 'Bind the approved qc_platform source before importing a release.');
    const finding = await readRelease(binding.serviceAlias, { sourceAgency: binding.sourceAgency,
      sourceCaseId: values['source-case'], releaseId: values.release, sourceCaseNumber: values['source-case-number'] });
    const result = service.importFinding({ finding, caseId: values.case, supervisorId: staff.id });
    console.log(`${result.imported ? 'QC finding linked' : 'QC finding already linked'}: ${result.id}`);
  }
} catch (error) {
  console.error(error instanceof AppError ? error.message : 'Could not complete the eligibility QC command. Check the options and agency storage permissions.');
  process.exitCode = 1;
} finally {
  db?.close();
}
