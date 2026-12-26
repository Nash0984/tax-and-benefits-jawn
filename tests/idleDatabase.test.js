import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createPostgresPool } from '../src/database/postgresPool.js';
import { createDatabaseProxy } from './helpers/databaseProxy.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

// The hosted database goes to sleep after five minutes with no queries and is billed for
// every hour it stays awake. One query on a repeating timer keeps it awake all month.
const IDLE_HOUR_MS = 3600; // One hour, with long waits running 1,000 times faster.

async function unusedPort() {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise((resolve) => reservation.close(resolve));
  return port;
}

async function startApplication(t, connectionString) {
  const directory = mkdtempSync(join(tmpdir(), 'idle-database-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const port = await unusedPort();
  const child = spawn(process.execPath, ['--import', './tests/helpers/fastLongTimers.js', 'src/start.js'], {
    cwd: new URL('../', import.meta.url),
    env: {
      ...process.env,
      APP_ENV: 'development',
      K_SERVICE: '',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIRECTORY: directory,
      DATABASE_URL: connectionString,
      NEON_DATABASE_URL: connectionString,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    try { await exited; } finally { clearTimeout(timer); }
  });
  const deadline = Date.now() + 15_000;
  while (!output.includes('platform is running on Neon PostgreSQL.')) {
    assert.equal(child.exitCode, null, `The application stopped before it was ready: ${output}`);
    assert.ok(Date.now() < deadline, `The application did not start in time: ${output}`);
    await wait(25);
  }
  return { origin: `http://127.0.0.1:${port}`, output: () => output };
}

async function assertNoTrafficForAnHour(proxy, situation) {
  // Let the last use finish: its cleanup runs and its connections close.
  await wait(500);
  const deadline = Date.now() + 5000;
  while (proxy.openConnections() > 0) {
    assert.ok(Date.now() < deadline, `${situation}, a database connection stayed open.`);
    await wait(25);
  }
  const before = proxy.traffic();
  await wait(IDLE_HOUR_MS);
  assert.deepEqual(proxy.traffic(), before, `${situation}, the idle application kept using the database.`);
}

test('an idle application leaves the database alone and wakes it for the next request', { timeout: 40_000 }, async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(() => fixture.close());
  const proxy = await createDatabaseProxy(fixture.connectionString);
  t.after(() => proxy.close());
  const application = await startApplication(t, proxy.connectionString);

  await assertNoTrafficForAnHour(proxy, 'After the start');

  const used = await fetch(`${application.origin}/api/finder/screen`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.ok(used.status < 500, `The request failed with ${used.status}.`);
  const { rows } = await fixture.pool.query('SELECT count(*)::int AS stored FROM platform_rate_limit_windows');
  assert.equal(rows[0].stored, 1, 'The request must reach the shared request counts for this test to mean anything.');
  await assertNoTrafficForAnHour(proxy, 'After a counted request');

  proxy.setWakeTime(2000);
  const woken = await fetch(`${application.origin}/readyz`);
  assert.equal(woken.status, 200);
  assert.equal(/_failed|pool_error/.test(application.output()), false, application.output());
});

test('a query waits for a slow wake and survives connections the database dropped', { timeout: 30_000 }, async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(() => fixture.close());
  const proxy = await createDatabaseProxy(fixture.connectionString);
  t.after(() => proxy.close());
  const lines = [];
  const pool = createPostgresPool({
    connectionString: proxy.connectionString,
    logger: { error: (event) => lines.push(event) },
  });
  t.after(() => pool.end());

  await pool.query('SELECT 1');
  const dropped = once(pool, 'remove');
  proxy.dropConnections();
  await dropped;
  assert.deepEqual(lines, ['database.pool_error']);

  proxy.setWakeTime(6000);
  const { rows } = await pool.query('SELECT 1 AS awake');
  assert.equal(rows[0].awake, 1);
});
