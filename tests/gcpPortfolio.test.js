import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseRuntimeConfig } from '../src/config/runtimeConfig.js';
import { createLogger, redactLogValue } from '../src/observability/logger.js';
import { buildAgencyDocumentObjectName, createGcsDocumentStore } from '../src/documents/gcsDocumentStore.js';
import { buildPostgresPoolConfig } from '../src/database/postgresPool.js';
import { applyPostgresSchemaReleases, applySqliteSchemaReleases, loadOrderedMigrations } from '../src/database/schemaRelease.js';
import { createAgencyRouter } from '../src/server/agencyRouter.js';
import { verifyGcpPortfolio } from '../scripts/gcp/verify-portfolio.mjs';
import { buildDeploymentPlan } from '../scripts/gcp/deploy-portfolio.mjs';

test('parseRuntimeConfig adapts cleanly for local and Cloud Run environments without exposing secrets', () => {
  const local = parseRuntimeConfig({}, { root: '/tmp/workspace' });
  assert.equal(local.isCloudRun, false);
  assert.equal(local.port, 3000);
  assert.equal(local.host, '127.0.0.1');
  assert.equal(local.logFormat, 'text');
  assert.equal(local.trustProxy, false);

  const cloudRun = parseRuntimeConfig(
    {
      K_SERVICE: 'civic-staging-tax-and-benefits-jawn',
      K_REVISION: 'civic-staging-tax-and-benefits-jawn-00001',
      APP_ENV: 'staging',
      DOCUMENT_STORAGE_BACKEND: 'gcs',
      GCS_DOCUMENT_BUCKET: 'my-project-civic-staging-agency-documents',
      CLOUD_SQL_INSTANCE: 'my-project:us-east1:civic-staging-pg16',
      NEUTRAL_HOSTNAMES: 'staging.example.gov, https://civic-staging.run.app',
      CLERK_SECRET_KEY: 'sk_test_example_not_logged',
    },
    { root: '/tmp/workspace' },
  );
  assert.equal(cloudRun.isCloudRun, true);
  assert.equal(cloudRun.port, 8080);
  assert.equal(cloudRun.host, '0.0.0.0');
  assert.equal(cloudRun.logFormat, 'json');
  assert.equal(cloudRun.trustProxy, true);
  assert.ok(cloudRun.neutralHostnames.includes('staging.example.gov'));
  assert.ok(cloudRun.neutralHostnames.includes('civic-staging.run.app'));
  assert.equal(cloudRun.secretsConfigured.clerkSecretKey, true);
  assert.equal(JSON.stringify(cloudRun).includes('sk_test_example_not_logged'), false);

  assert.throws(
    () => parseRuntimeConfig({ DOCUMENT_STORAGE_BACKEND: 'gcs' }),
    /GCS_DOCUMENT_BUCKET/,
  );
  assert.throws(
    () => parseRuntimeConfig({ CLOUD_SQL_INSTANCE: 'bad-format' }),
    /CLOUD_SQL_INSTANCE/,
  );
  assert.throws(
    () => parseRuntimeConfig({ PORT: '99999' }),
    /PORT/,
  );
});

test('structured logger formats Cloud Logging JSON and redacts sensitive fields', () => {
  const lines = [];
  const logger = createLogger({
    format: 'json',
    service: 'tax-and-benefits-jawn',
    revision: 'rev-1',
    stdout: { write: (line) => lines.push(line) },
    stderr: { write: (line) => lines.push(line) },
  });

  logger.info('request.completed', {
    requestId: 'req-123',
    authorization: 'Bearer top-secret-token',
    nested: { sessionToken: 'abc', safeField: 'visible' },
  });

  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.severity, 'INFO');
  assert.equal(parsed.service, 'tax-and-benefits-jawn');
  assert.equal(parsed.authorization, '[REDACTED]');
  assert.equal(parsed.nested.sessionToken, '[REDACTED]');
  assert.equal(parsed.nested.safeField, 'visible');
  assert.equal(redactLogValue({ ssn: '000-00-0000' }).ssn, '[REDACTED]');
});

test('GCS document store enforces agency isolation, magic bytes, and round-trip operations', async () => {
  const objects = new Map();
  const fakeFetch = async (url, options = {}) => {
    assert.equal(options.headers?.authorization, 'Bearer test-access-token');
    const parsedUrl = new URL(url);
    if (options.method === 'POST' && parsedUrl.pathname.startsWith('/upload/storage/v1/b/')) {
      const name = parsedUrl.searchParams.get('name');
      objects.set(name, { body: Buffer.from(options.body), headers: options.headers });
      return new Response(JSON.stringify({ name }), { status: 200 });
    }
    const objectMatch = parsedUrl.pathname.match(/^\/storage\/v1\/b\/[^/]+\/o\/(.+)$/);
    const objectName = decodeURIComponent(objectMatch[1]);
    if (options.method === 'GET') {
      const stored = objects.get(objectName);
      if (!stored) return new Response('', { status: 404 });
      if (parsedUrl.searchParams.get('alt') === 'media') {
        return new Response(stored.body, { status: 200 });
      }
      return new Response(JSON.stringify({ name: objectName }), { status: 200 });
    }
    if (options.method === 'DELETE') {
      if (!objects.has(objectName)) return new Response('', { status: 404 });
      objects.delete(objectName);
      return new Response(null, { status: 204 });
    }
    return new Response('', { status: 400 });
  };

  const store = createGcsDocumentStore({
    bucket: 'civic-staging-agency-documents',
    agencyId: 'pennsylvania-demo',
    getAccessToken: async () => 'test-access-token',
    fetchImpl: fakeFetch,
  });

  const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
  const saved = await store.save(pdfBytes, 'pdf');
  assert.ok(saved.objectPath.startsWith('agencies/pennsylvania-demo/documents/'));
  assert.equal(await store.exists(saved.storedName), true);
  assert.deepEqual(await store.read(saved.storedName), pdfBytes);
  assert.equal(await store.delete(saved.storedName), true);
  assert.equal(await store.exists(saved.storedName), false);

  await assert.rejects(() => store.save(Buffer.from('plain text'), 'pdf'), /allowed file type/);
  assert.throws(
    () => buildAgencyDocumentObjectName({ agencyId: '../other', storedName: saved.storedName }),
    /Invalid agencyId/,
  );
  assert.throws(
    () => buildAgencyDocumentObjectName({ agencyId: 'pennsylvania-demo', storedName: '../escape.pdf' }),
    /Invalid stored document name/,
  );
});

test('buildPostgresPoolConfig supports DATABASE_URL, NEON_DATABASE_URL, and Cloud SQL sockets', () => {
  const fromUrl = buildPostgresPoolConfig({
    connectionString: 'postgres://user:pass@db.example.internal:5432/jawn_platform',
    sslMode: 'require',
  });
  assert.equal(fromUrl.connectionString, 'postgres://user:pass@db.example.internal:5432/jawn_platform');
  assert.deepEqual(fromUrl.ssl, { rejectUnauthorized: true });

  const fromCloudSql = buildPostgresPoolConfig({
    connectionString: '',
    cloudSqlInstance: 'my-project:us-east1:civic-staging-pg16',
    database: 'jawn_platform',
    user: 'jawn_app',
  });
  assert.equal(fromCloudSql.host, '/cloudsql/my-project:us-east1:civic-staging-pg16');
  assert.equal(fromCloudSql.database, 'jawn_platform');

  assert.throws(
    () => buildPostgresPoolConfig({ connectionString: '', cloudSqlInstance: '' }),
    /must be configured/,
  );
});

test('schema release runner applies ordered migrations idempotently and rejects checksum drift', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'schema-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  writeFileSync(join(dir, '0001_initial.sql'), 'CREATE TABLE sample_items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);');
  writeFileSync(join(dir, '0002_seed.sql'), "INSERT INTO sample_items (id, name) VALUES (1, 'ready');");

  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());

  const firstRun = applySqliteSchemaReleases(db, loadOrderedMigrations(dir));
  assert.deepEqual(firstRun.applied, ['0001_initial', '0002_seed']);
  assert.deepEqual(firstRun.skipped, []);

  const secondRun = applySqliteSchemaReleases(db, loadOrderedMigrations(dir));
  assert.deepEqual(secondRun.applied, []);
  assert.deepEqual(secondRun.skipped, ['0001_initial', '0002_seed']);

  writeFileSync(join(dir, '0001_initial.sql'), 'CREATE TABLE sample_items (id INTEGER PRIMARY KEY, name TEXT);');
  assert.throws(() => applySqliteSchemaReleases(db, loadOrderedMigrations(dir)), /checksum mismatch/);
});

test('PostgreSQL schema release runner loads 8-digit postgresMigrations and applies them idempotently', async () => {
  const migrations = loadOrderedMigrations(resolve('src/database/postgresMigrations'));
  assert.ok(migrations.length >= 1);
  assert.ok(migrations.some((item) => item.id === '20261214_pa_shared_rules'));

  const appliedRows = new Map();
  const executedSql = [];
  const fakePool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT sha256 FROM schema_releases')) {
        const sha = appliedRows.get(params[0]);
        return { rows: sha ? [{ sha256: sha }] : [] };
      }
      return { rows: [] };
    },
    async connect() {
      return {
        async query(sql, params = []) {
          if (sql.includes('INSERT INTO schema_releases')) {
            appliedRows.set(params[0], params[1]);
          } else if (sql !== 'BEGIN' && sql !== 'COMMIT' && sql !== 'ROLLBACK') {
            executedSql.push(sql);
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };

  const first = await applyPostgresSchemaReleases(fakePool, migrations);
  assert.equal(first.applied.length, migrations.length);
  assert.equal(first.skipped.length, 0);
  assert.equal(executedSql.length, migrations.length);

  const second = await applyPostgresSchemaReleases(fakePool, migrations);
  assert.equal(second.applied.length, 0);
  assert.equal(second.skipped.length, migrations.length);

  const tampered = migrations.map((item, idx) => (idx === 0 ? { ...item, sha256: 'tampered' } : item));
  await assert.rejects(() => applyPostgresSchemaReleases(fakePool, tampered), /checksum mismatch/);
});

test('Google Cloud portfolio manifest, Terraform, Dockerfile, and deployment plan enforce scope and exclusions', () => {
  const verification = verifyGcpPortfolio();
  assert.equal(verification.ok, true, verification.errors.join('; '));
  assert.equal(verification.repositoryCount, 8);
  assert.equal(verification.excludedCount, 4);

  const plan = buildDeploymentPlan({
    projectId: 'civic-portfolio-staging',
    region: 'us-east1',
    environment: 'staging',
    imageTag: 'abc1234',
  });
  assert.equal(plan.steps.length, 3);
  assert.equal(plan.excludedRepositories.includes('qc_platform_ag'), true);
  assert.equal(plan.excludedRepositories.includes('JAWNmono1'), true);

  assert.throws(
    () => buildDeploymentPlan({ projectId: 'civic-portfolio-prod', environment: 'production' }),
    /production cutover requires separate explicit approval/,
  );
});

test('agencyRouter serves /healthz and /readyz and rejects unconfigured hostnames with 421', async (t) => {
  let healthy = true;
  const router = createAgencyRouter({
    tenants: [],
    neutralHostnames: ['localhost', '127.0.0.1'],
    entryServer: { emit() {} },
    healthCheck: () => {
      if (!healthy) throw new Error('db unavailable');
    },
  });

  await new Promise((resolve) => router.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => router.close(resolve)));
  const { port } = router.address();

  const healthRes = await fetch(`http://127.0.0.1:${port}/healthz`);
  assert.equal(healthRes.status, 200);
  assert.equal((await healthRes.json()).status, 'ok');

  const readyRes = await fetch(`http://127.0.0.1:${port}/readyz`);
  assert.equal(readyRes.status, 200);
  assert.equal((await readyRes.json()).status, 'ready');

  healthy = false;
  const failedReady = await fetch(`http://127.0.0.1:${port}/readyz`);
  assert.equal(failedReady.status, 503);
  assert.equal((await failedReady.json()).status, 'not_ready');
});

test('agencyRouter allows Cloud Run /healthz and /readyz probes on unconfigured run.app and IP hosts', async (t) => {
  const router = createAgencyRouter({
    tenants: [],
    neutralHostnames: ['localhost', '127.0.0.1'],
    entryServer: { emit() {} },
    allowUnconfiguredHealthProbes: true,
    healthCheck: async () => {},
  });

  await new Promise((resolve) => router.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => router.close(resolve)));
  const { port } = router.address();

  const requestWithHost = (hostHeader, path) => new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, headers: { host: hostHeader } }, (res) => {
      res.resume();
      res.once('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });

  assert.equal(await requestWithHost('civic-staging-jawn.a.run.app', '/healthz'), 200);
  assert.equal(await requestWithHost('10.0.0.5', '/readyz'), 200);
  assert.equal(await requestWithHost('unconfigured.example.test', '/'), 421);
});
