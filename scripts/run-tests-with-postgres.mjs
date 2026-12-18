import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

// Debian and Ubuntu packages install initdb under /usr/lib/postgresql/<version>/bin
// without adding it to PATH. Append the newest installed version so a plain
// `npm test` works there.
function packagedPostgresBin() {
  const base = '/usr/lib/postgresql';
  if (!existsSync(base)) return null;
  const versions = readdirSync(base).filter((name) => /^\d+$/.test(name)).sort((a, b) => Number(b) - Number(a));
  const found = versions.map((name) => join(base, name, 'bin')).find((dir) => existsSync(join(dir, 'initdb')));
  return found ?? null;
}
const packagedBin = packagedPostgresBin();

const baseEnvironment = {
  PATH: packagedBin ? `${process.env.PATH}:${packagedBin}` : process.env.PATH,
  HOME: process.env.HOME,
  LANG: 'C',
  LC_ALL: 'C',
};

function checked(command, args, options = {}) {
  const result = spawnSync(command, args, {
    env: baseEnvironment,
    encoding: 'utf8',
    timeout: 60_000,
    ...options,
  });
  if (result.error) {
    throw new Error(`Could not run ${command}: ${result.error.message}`, { cause: result.error });
  }
  if (result.status !== 0) {
    const detail = result.stderr?.trim() || result.stdout?.trim() || `exit status ${result.status}`;
    throw new Error(`${command} failed: ${detail}`);
  }
  return result;
}

async function loopbackPort() {
  const probe = createServer();
  try {
    await new Promise((resolve, reject) => probe.once('error', reject).listen(0, '127.0.0.1', resolve));
    return probe.address().port;
  } finally {
    if (probe.listening) await new Promise((resolve) => probe.close(resolve));
  }
}

function commandAvailable(command) {
  const result = spawnSync(command, ['--version'], {
    env: baseEnvironment,
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`PostgreSQL's ${command} command is required to run the test suite.`);
  }
}

function stopCluster(directory) {
  const status = spawnSync('pg_ctl', ['-D', directory, 'status'], {
    env: baseEnvironment,
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (status.status === 0) {
    execFileSync('pg_ctl', ['-D', directory, '-m', 'fast', '-t', '15', '-w', 'stop'], {
      env: baseEnvironment,
      stdio: 'inherit',
      timeout: 20_000,
    });
  }
}

if (process.getuid?.() === 0) {
  throw new Error('Run the test suite as a non-root user so PostgreSQL can create its temporary cluster safely.');
}

const root = mkdtempSync(join(tmpdir(), 'jawn-tests-postgres-'));
const pgdata = join(root, 'cluster');
const logPath = join(root, 'postgres.log');
const testArguments = process.argv.slice(2);
const requireBrowserTests = testArguments.includes('--require-browser-tests');
const nodeTestArguments = testArguments.filter((argument) => argument !== '--require-browser-tests');
let clusterStartAttempted = false;
let testProcess;
let exitCode = 1;

try {
  commandAvailable('initdb');
  commandAvailable('pg_ctl');
  const port = await loopbackPort();
  const databaseUser = userInfo().username;

  checked('initdb', [
    '-D', pgdata,
    `--username=${databaseUser}`,
    '--auth-local=trust',
    '--auth-host=trust',
    '--no-locale',
    '--encoding=UTF8',
    '--no-instructions',
  ]);

  clusterStartAttempted = true;
  try {
    checked('pg_ctl', [
      '-D', pgdata,
      '-l', logPath,
      '-o', `-h 127.0.0.1 -p ${port} -k ${root} -c listen_addresses=127.0.0.1`,
      '-t', '30',
      '-w', 'start',
    ]);
  } catch (error) {
    const log = readFileSync(logPath, 'utf8').slice(-4000);
    throw new Error(`${error.message}${log ? `\n${log}` : ''}`, { cause: error });
  }

  const testUrl = new URL(`postgresql://${encodeURIComponent(databaseUser)}@127.0.0.1:${port}/postgres`);
  testUrl.searchParams.set('sslmode', 'disable');
  // The browser workflows load the generated USWDS and staff sign-in bundles in
  // public/uswds-build and public/auth-build. Both are gitignored, and CI installs
  // with --ignore-scripts, so build them here or those workflows fail on a clean checkout.
  checked(process.execPath, ['scripts/build-staff-auth.js'], { timeout: 180_000 });

  // Two causes made the browser workflows fail. Missing generated assets failed 4
  // deterministically (fixed above). CPU contention then failed 1 to 2 more with page
  // timing errors at the default concurrency on a 4 CPU host. Run files one at a time
  // unless the caller picks a value.
  const concurrencyChosen = nodeTestArguments.some((argument) => argument.startsWith('--test-concurrency'));
  const concurrencyArguments = concurrencyChosen ? [] : ['--test-concurrency=1'];
  testProcess = spawn(process.execPath, ['--test', ...concurrencyArguments, ...nodeTestArguments], {
    env: {
      ...process.env,
      TEST_DATABASE_URL: testUrl.toString(),
      ...(requireBrowserTests ? { REQUIRE_BROWSER_TESTS: '1' } : {}),
    },
    stdio: 'inherit',
  });

  const forwardSignal = (signal) => testProcess?.kill(signal);
  process.on('SIGINT', forwardSignal);
  process.on('SIGTERM', forwardSignal);
  try {
    exitCode = await new Promise((resolve, reject) => {
      testProcess.once('error', reject);
      testProcess.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    });
  } finally {
    process.off('SIGINT', forwardSignal);
    process.off('SIGTERM', forwardSignal);
  }
} catch (error) {
  console.error(error.message);
  exitCode = 1;
} finally {
  if (clusterStartAttempted) {
    try {
      stopCluster(pgdata);
    } catch (error) {
      console.error(`Could not stop the temporary PostgreSQL test server: ${error.message}`);
      exitCode = 1;
    }
  }
  rmSync(root, { recursive: true, force: true });
}

process.exitCode = exitCode;
