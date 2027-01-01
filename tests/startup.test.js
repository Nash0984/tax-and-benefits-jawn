import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

test('the actual startup accepts the configured preview hostname exactly once', { timeout: 20000 }, async (t) => {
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
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIRECTORY: directory, DEVELOPMENT_PREVIEW_HOST: previewHostname,
      NEON_DATABASE_URL: fixture.connectionString, DATABASE_URL: fixture.connectionString },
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
  assert.equal(await get(previewHostname, '/readyz'), 200);
  assert.equal(await get(previewHostname, '/signin.html'), 302);
  assert.equal(await get(previewHostname, '/sign-in'), 200);
  assert.equal(await get(previewHostname, '/sign-up/sso-callback'), 200);
  assert.equal(await get('localhost', '/healthz'), 200);
  assert.equal(await get('synthetic-alt.localhost', '/healthz'), 200);
  assert.equal(await get('unconfigured.example.test', '/healthz'), 421);
});

test('startup reports a database setup failure without exposing connection details', { timeout: 20000 }, async (t) => {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const unavailablePort = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));

  const directory = mkdtempSync(join(tmpdir(), 'startup-failure-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connectionString = `postgres://startup:private-password@127.0.0.1:${unavailablePort}/startup?sslmode=disable`;
  const child = spawn(process.execPath, ['src/start.js'], {
    cwd: new URL('../', import.meta.url),
    env: {
      ...process.env,
      APP_ENV: 'development',
      K_SERVICE: '',
      HOST: '127.0.0.1',
      PORT: '3000',
      LOG_FORMAT: 'json',
      DATA_DIRECTORY: directory,
      DATABASE_SSL_MODE: 'disable',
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

  const [code] = await once(child, 'exit');
  assert.equal(code, 1);
  const events = output.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  const failure = events.find((event) => event.event === 'startup.failed');
  assert.ok(failure);
  assert.equal(failure.stage, 'platform_database_setup');
  assert.equal(typeof failure.error.name, 'string');
  assert.match(failure.reason, /ECONNREFUSED/);
  assert.equal(output.includes('private-password'), false);
  assert.equal(output.includes(connectionString), false);
});
