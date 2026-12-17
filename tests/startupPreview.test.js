import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

test('startup assigns the Replit development alias once and serves its exact-host health check', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(() => fixture.close());
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const directory = mkdtempSync(join(tmpdir(), 'delivery-startup-'));
  const child = spawn(process.execPath, ['src/start.js'], {
    // Synthetic Clerk fixture, the same kind tests/startup.test.js uses, so the test does not depend on the host's provisioned keys.
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIRECTORY: directory, REPLIT_DEV_DOMAIN: 'preview.example.replit.dev',
      NEON_DATABASE_URL: fixture.connectionString, DATABASE_URL: fixture.connectionString,
      CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from('synthetic.clerk.accounts.dev$').toString('base64')}`,
      CLERK_SECRET_KEY: 'sk_test_synthetic_fixture_not_a_real_key',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((resolve) => child.once('exit', resolve));
    }
    rmSync(directory, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Startup did not become ready.')), 30_000);
    child.once('exit', () => { clearTimeout(timer); reject(new Error('Startup exited before serving requests.')); });
    child.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('Benefits and services platform is running on Neon PostgreSQL.')) { clearTimeout(timer); resolve(); }
    });
  });
  const status = await new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path: '/healthz', headers: { host: 'preview.example.replit.dev' } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(status, 200);
});
