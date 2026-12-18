import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { AppError } from '../errors.js';
import { readQcPlatformRelease } from './qcPlatformReleaseAdapter.js';
import { qcReference, matches } from './releasedSnapFinding.js';

const PSQL_SEARCH_PATHS = ['/usr/bin/psql', '/usr/local/bin/psql', '/bin/psql'];
const ABSOLUTE_EXECUTABLE_PATH = /^\/[A-Za-z0-9._/-]+$/;

function resolvePsqlBinary() {
  const configured = process.env.PSQL_BIN;
  if (typeof configured === 'string' && ABSOLUTE_EXECUTABLE_PATH.test(configured) && !configured.includes('..') && existsSync(configured)) {
    return configured;
  }
  return PSQL_SEARCH_PATHS.find((candidate) => existsSync(candidate)) ?? '/usr/bin/psql';
}

// Use the agency's existing read-only libpq service. The browser supplies
// neither a database address nor credentials.
export async function readQcPlatformConnection(service, scope) {
  if (!matches(qcReference, service)) {
    throw new AppError(400, 'invalid_qc_service', 'Use the approved QC connection for this agency.');
  }
  const psqlBinary = resolvePsqlBinary();
  const names = ['source_agency', 'source_case', 'release_id', 'source_case_number'];
  return readQcPlatformRelease({ ...scope, query: async (statement, params) => {
    // The adapter has checked every value against the identifier allow-list.
    // Keep case references off the child process's command line.
    const values = params.map((value, i) => `\\set ${names[i]} '${value}'`).join('\n');
    const sql = statement.replace(/\$([1-4])/g, (_match, n) => `:'${names[Number(n) - 1]}'`);
    const input = `${values}\nBEGIN READ ONLY;\nSET LOCAL statement_timeout='10s';\nSELECT row_to_json(finding) FROM (${sql}) AS finding;\nCOMMIT;\n`;
    try {
      const { stdout } = await new Promise((resolve, reject) => {
        const child = execFile(psqlBinary, ['-X', '-w', '-qAt', '-f', '-', '-v', 'ON_ERROR_STOP=1'], {
          env: { ...process.env, PGSERVICE: service, PGCONNECT_TIMEOUT: '5' },
          timeout: 16000, maxBuffer: 64 * 1024,
        }, (error, stdout) => error ? reject(error) : resolve({ stdout }));
        child.stdin.on('error', reject);
        child.stdin.end(input);
      });
      return { rows: stdout.trim() ? stdout.trim().split('\n').map((line) => JSON.parse(line)) : [] };
    } catch {
      throw new AppError(503, 'qc_source_unavailable', 'The approved QC system did not respond. Try again or ask your agency administrator to check the connection.');
    }
  } });
}
