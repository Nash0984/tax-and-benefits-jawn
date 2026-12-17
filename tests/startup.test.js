import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

test('the actual startup accepts the Replit preview hostname exactly once', { timeout: 20000 }, async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(() => fixture.close());
  const directory = mkdtempSync(join(tmpdir(), 'startup-preview-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const previewHostname = 'synthetic-preview.example.test';
  const child = spawn(process.execPath, ['src/start.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIRECTORY: directory, REPLIT_DEV_DOMAIN: previewHostname,
      NEON_DATABASE_URL: fixture.connectionString, DATABASE_URL: fixture.connectionString,
      CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from('synthetic.clerk.accounts.dev$').toString('base64')}`,
      CLERK_SECRET_KEY: 'sk_test_synthetic_fixture_not_a_real_key' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    try { await exited; } finally { clearTimeout(timer); }
  });
  await new Promise((resolve, reject) => {
    let output = '';
    let errors = '';
    const timer = setTimeout(() => reject(new Error('Application did not start in time.')), 15000);
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.includes('Benefits and services platform is running on Neon PostgreSQL.')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (chunk) => { errors += chunk; });
    child.once('error', (error) => { clearTimeout(timer); reject(error); });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Application exited before startup (code ${code}): ${errors}`));
    });
  });
  // Use node:http rather than fetch so the explicit Host header is preserved.
  function get(hostname, path) {
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, headers: { host: hostname } }, (response) => {
        response.resume();
        response.once('end', () => resolve(response.statusCode));
      });
      req.on('error', reject);
      req.end();
    });
  }
  assert.equal(await get(previewHostname, '/healthz'), 200);
  assert.equal(await get(previewHostname, '/signin.html'), 302);
  assert.equal(await get(previewHostname, '/sign-in'), 200);
  assert.equal(await get(previewHostname, '/sign-up/sso-callback'), 200);
  assert.equal(await get('localhost', '/healthz'), 200);
  assert.equal(await get('synthetic-alt.localhost', '/healthz'), 200);
  assert.equal(await get('unconfigured.example.test', '/healthz'), 421);
});
