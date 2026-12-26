import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { loadRuleSets } from '../src/calculation/snapRules.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { createDocumentStore } from '../src/documents/documentStore.js';
import { createAgencyProfile } from '../src/eligibility/agencyProfile.js';
import { createEmployerRecordSource } from '../src/income/employerRecordSource.js';
import { checkAbawdRules } from '../src/partners/abawdRules.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { DEFAULT_MAX_RECORD_AGE_MS } from '../src/partners/partnerService.js';
import { createServer } from '../src/server/createServer.js';
import { isSecureRequest, requireHttpsForExternalHost } from '../src/server/httpHelpers.js';
import { createOidcGateway } from '../src/server/oidcGateway.js';
import { createSupportWorkspace } from '../src/support/supportWorkspace.js';
import { startTestServer } from './helpers/startTestServer.js';
import { seedSyntheticRetentionPolicy } from './helpers/syntheticRetentionPolicy.js';

const root = new URL('../', import.meta.url);
const readJson = (...parts) => JSON.parse(readFileSync(new URL(parts.join('/'), root), 'utf8'));
const ruleSets = loadRuleSets(new URL('../rules', import.meta.url).pathname);
const abawdRules = checkAbawdRules(readJson('rules', 'abawd', 'abawd-pl119-21.json'));
const partnerApiSpec = readJson('spec', 'abawd-partner-api.openapi.json');
const employerRecords = createEmployerRecordSource(readJson('sample', 'employer-records.json'));
const publicDirectory = new URL('../public', import.meta.url).pathname;
const baseProfile = readJson('config', 'iee-agency-profiles.json').profiles[0];
const TEST_PASSWORD = 'correct-horse-battery';
const LONG_SECRET = 'synthetic-session-secret-that-is-well-over-32-bytes-long-0123456789';

function withEnv(updates, fn) {
  const previous = new Map();
  for (const [key, value] of Object.entries(updates)) {
    previous.set(key, Object.hasOwn(process.env, key) ? process.env[key] : undefined);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const restore = () => {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  let result;
  try {
    result = fn();
  } catch (error) {
    restore();
    throw error;
  }
  if (result && typeof result.then === 'function') {
    return result.finally(restore);
  }
  restore();
  return result;
}

function sendHttp(port, hostname, path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const requestHeaders = { host: `${hostname}:${port}`, ...headers };
  if (cookie) requestHeaders.cookie = cookie;
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  if (payload !== undefined) requestHeaders['content-type'] = 'application/json';
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: requestHeaders }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        resolve({ status: res.statusCode, json, text, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function startExternalTenantServer({
  agencyId = 'partner-tls-agency',
  hostname = 'partner-tls.example.test',
  trustProxy = false,
  clock = () => new Date('2026-11-10T12:00:00Z'),
  partnerLimits = {},
} = {}) {
  const db = openDatabase(':memory:');
  const uploadRoot = mkdtempSync(join(tmpdir(), 'security-hardening-'));
  const profile = createAgencyProfile({
    ...baseProfile,
    agencyId,
    displayName: 'Partner TLS Agency',
    stateCode: null,
    hostnames: [hostname],
    branding: { primaryColor: '#005EA8', accentColor: '#FFBE2E' },
  });
  seedSyntheticRetentionPolicy(db, agencyId);
  const auth = createStaffAuth({ db, clock });
  auth.createUser({ username: 'admin', displayName: 'Admin', role: 'admin', password: TEST_PASSWORD }, 'test');
  db.prepare(`INSERT INTO staff_program_assignments(agency_id,staff_id,program_code)
    SELECT ?,id,'SNAP' FROM staff_users`).run(agencyId);
  const server = createServer({
    tenants: [{
      agencyId,
      profile,
      hostnames: [hostname],
      db,
      documentStore: createDocumentStore(join(uploadRoot, 'documents')),
      options: { agencyName: 'Partner TLS Agency', helpPhone: '', branding: profile.branding },
      partnerRules: abawdRules,
      partnerRuleSetId: abawdRules.id,
    }],
    defaultAgencyId: agencyId,
    ruleSets,
    abawdRules,
    partnerApiSpec,
    options: {},
    employerRecords,
    publicDirectory,
    staffAuthMode: 'local',
    trustProxy,
    clock,
    partnerLimits,
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        db,
        hostname,
        port: server.address().port,
        close: async () => {
          await new Promise((done) => server.close(done));
          db.close();
          rmSync(uploadRoot, { recursive: true, force: true });
        },
      });
    });
  });
}

function signedRecord(privateKey, overrides = {}) {
  const record = {
    schemaVersion: '1.0',
    recordId: 'fresh-rec-1',
    partnerId: 'pantry-tls',
    personId: 'person-tls-1',
    recordType: 'hours',
    issuedAt: '2026-11-10T12:00:00Z',
    hours: { month: '2026-10', activity: 'volunteer', hours: 80 },
    ...overrides,
  };
  return { record, signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), privateKey).toString('base64') };
}

test('support workspace does not fall back to SESSION_SECRET for content encryption', (t) => {
  return withEnv({ SESSION_SECRET: LONG_SECRET, SUPPORT_CONTENT_ENCRYPTION_KEY: undefined }, () => {
    const db = openDatabase(':memory:');
    t.after(() => db.close());
    const auth = createStaffAuth({ db });
    const admin = auth.createUser({ username: 'admin', displayName: 'Admin', role: 'admin', password: TEST_PASSWORD }, 'test').user;
    const workspace = createSupportWorkspace({ db, agencyId: 'key-sep', agencyName: 'Key Separation Test' });
    assert.equal(workspace.overview(admin).replyContentPolicy.encryptionAvailable, false);
    assert.throws(
      () => workspace.proposeReplyContentPolicy({ purpose: 'Verify key separation', accessRoles: ['admin'], retentionDays: 30 }, admin),
      (error) => error.status === 503 && error.code === 'support_reply_encryption_unavailable',
    );
  });
});

test('support workspace accepts an explicit SUPPORT_CONTENT_ENCRYPTION_KEY', (t) => {
  return withEnv({ SESSION_SECRET: undefined, SUPPORT_CONTENT_ENCRYPTION_KEY: LONG_SECRET }, () => {
    const db = openDatabase(':memory:');
    t.after(() => db.close());
    const auth = createStaffAuth({ db });
    const admin = auth.createUser({ username: 'admin', displayName: 'Admin', role: 'admin', password: TEST_PASSWORD }, 'test').user;
    const workspace = createSupportWorkspace({ db, agencyId: 'key-sep-ok', agencyName: 'Key Separation Test' });
    assert.equal(workspace.overview(admin).replyContentPolicy.encryptionAvailable, true);
    const created = workspace.proposeReplyContentPolicy(
      { purpose: 'Verify explicit encryption key', accessRoles: ['admin'], retentionDays: 30 },
      admin,
    );
    assert.equal(created.replyContentPolicy.pending.status, 'pending_review');
  });
});

test('createServer refuses reply retention policy when only SESSION_SECRET is set', async (t) => {
  await withEnv({ SESSION_SECRET: LONG_SECRET, SUPPORT_CONTENT_ENCRYPTION_KEY: undefined }, async () => {
    const app = await startExternalTenantServer({ agencyId: 'srv-key-sep', hostname: 'key-sep.example.test' });
    t.after(() => app.close());
    const login = await sendHttp(app.port, app.hostname, '/api/auth/signin', {
      method: 'POST',
      body: { username: 'admin', password: TEST_PASSWORD },
    });
    assert.equal(login.status, 200);
    const cookie = login.headers['set-cookie'][0].split(';')[0];
    const proposed = await sendHttp(app.port, app.hostname, '/api/support/reply-content-policy', {
      method: 'POST',
      cookie,
      body: { purpose: 'Should fail without dedicated key', accessRoles: ['admin'], retentionDays: 30 },
    });
    assert.equal(proposed.status, 503);
    assert.equal(proposed.json.error, 'support_reply_encryption_unavailable');
  });
});

test('OIDC gateway ignores SESSION_SECRET when OIDC_SESSION_SECRET is unset', async (t) => {
  let tokenCalls = 0;
  const idp = createHttpServer((req, res) => {
    if (req.url === '/.well-known/openid-configuration') {
      const origin = `http://127.0.0.1:${idp.address().port}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        jwks_uri: `${origin}/jwks`,
      }));
      return;
    }
    if (req.url === '/token') {
      tokenCalls += 1;
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_grant' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => idp.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => idp.close(resolve)));

  await withEnv({ SESSION_SECRET: LONG_SECRET, OIDC_SESSION_SECRET: undefined }, async () => {
    const downstream = createHttpServer((_req, res) => { res.writeHead(200); res.end('ok'); });
    const issuerUrl = `http://127.0.0.1:${idp.address().port}`;
    const oidcConfig = { issuerUrl, clientId: 'client-1', clientSecret: 'secret-1' };
    const gwA = createOidcGateway({ router: downstream, publicDirectory, oidcConfig });
    const gwB = createOidcGateway({ router: downstream, publicDirectory, oidcConfig });
    await Promise.all([
      new Promise((resolve) => gwA.listen(0, '127.0.0.1', resolve)),
      new Promise((resolve) => gwB.listen(0, '127.0.0.1', resolve)),
    ]);
    t.after(() => Promise.all([
      new Promise((resolve) => gwA.close(resolve)),
      new Promise((resolve) => gwB.close(resolve)),
    ]));

    const baseA = `http://127.0.0.1:${gwA.address().port}`;
    const baseB = `http://127.0.0.1:${gwB.address().port}`;
    const login = await fetch(`${baseA}/auth/oidc/login`, { redirect: 'manual' });
    assert.equal(login.status, 302);
    const state = new URL(login.headers.get('location')).searchParams.get('state');
    const cookie = login.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');

    const crossGateway = await fetch(`${baseB}/auth/oidc/callback?code=fake&state=${encodeURIComponent(state)}`, {
      headers: { cookie },
      redirect: 'manual',
    });
    assert.equal(crossGateway.status, 400);
    assert.equal((await crossGateway.json()).error, 'invalid_oidc_state');
    assert.equal(tokenCalls, 0);

    const sameGateway = await fetch(`${baseA}/auth/oidc/callback?code=fake&state=${encodeURIComponent(state)}`, {
      headers: { cookie },
      redirect: 'manual',
    });
    assert.equal(tokenCalls, 1);
    assert.notEqual(sameGateway.status, 400);
  });
});

test('partner records reject signatures older than the freshness window and accept records at the boundary', async (t) => {
  const fixedNow = new Date('2026-11-10T12:00:00Z');
  const keys = generateKeyPairSync('ed25519');
  const app = await startTestServer({ clock: () => fixedNow });
  t.after(() => app.close());
  await app.call('/api/admin/partners', {
    method: 'POST',
    body: {
      id: 'pantry-tls',
      name: 'Freshness Pantry',
      partnerType: 'volunteer_site',
      publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }),
    },
  });
  await app.call('/api/consents', { method: 'POST', body: { personId: 'person-tls-1', partnerId: 'pantry-tls' } });

  const stale = await app.call('/api/partner/records', {
    method: 'POST',
    body: signedRecord(keys.privateKey, {
      recordId: 'stale-rec-1',
      issuedAt: new Date(fixedNow.getTime() - DEFAULT_MAX_RECORD_AGE_MS - 60_000).toISOString(),
    }),
  });
  assert.equal(stale.status, 400);
  assert.equal(stale.json.error, 'issued_too_old');
  const auditRow = app.db.prepare(
    "SELECT details_json FROM audit_log WHERE event = 'partner.record_rejected' ORDER BY seq DESC LIMIT 1",
  ).get();
  assert.equal(JSON.parse(auditRow.details_json).reason, 'issued_too_old');

  const boundary = await app.call('/api/partner/records', {
    method: 'POST',
    body: signedRecord(keys.privateKey, {
      recordId: 'boundary-rec-1',
      issuedAt: new Date(fixedNow.getTime() - DEFAULT_MAX_RECORD_AGE_MS).toISOString(),
    }),
  });
  assert.equal(boundary.status, 201);
});

test('partner freshness window can be configured via partnerLimits.maxRecordAgeMs', async (t) => {
  const fixedNow = new Date('2026-11-10T12:00:00Z');
  const keys = generateKeyPairSync('ed25519');
  const app = await startTestServer({ clock: () => fixedNow, partnerLimits: { maxRecordAgeMs: 60_000 } });
  t.after(() => app.close());
  await app.call('/api/admin/partners', {
    method: 'POST',
    body: {
      id: 'pantry-tls',
      name: 'Short Window Pantry',
      partnerType: 'volunteer_site',
      publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }),
    },
  });
  await app.call('/api/consents', { method: 'POST', body: { personId: 'person-tls-1', partnerId: 'pantry-tls' } });

  const tooOld = await app.call('/api/partner/records', {
    method: 'POST',
    body: signedRecord(keys.privateKey, {
      recordId: 'short-stale',
      issuedAt: new Date(fixedNow.getTime() - 61_000).toISOString(),
    }),
  });
  assert.equal(tooOld.status, 400);
  assert.equal(tooOld.json.error, 'issued_too_old');

  const fresh = await app.call('/api/partner/records', {
    method: 'POST',
    body: signedRecord(keys.privateKey, {
      recordId: 'short-fresh',
      issuedAt: new Date(fixedNow.getTime() - 30_000).toISOString(),
    }),
  });
  assert.equal(fresh.status, 201);
});

test('isSecureRequest and requireHttpsForExternalHost prevent proxy header spoofing', () => {
  assert.equal(isSecureRequest({ socket: { encrypted: true }, headers: {} }, false), true);
  assert.equal(isSecureRequest({ socket: { encrypted: false }, headers: { 'x-forwarded-proto': 'https' } }, false), false);
  assert.equal(isSecureRequest({ socket: { encrypted: false }, headers: { 'x-forwarded-proto': 'https' } }, true), true);
  assert.equal(isSecureRequest({ socket: { encrypted: false }, headers: { 'x-forwarded-proto': 'https, http' } }, true), true);
  assert.equal(isSecureRequest({ socket: { encrypted: false }, headers: { 'x-forwarded-proto': 'http' } }, true), false);

  for (const host of ['localhost:3000', '127.0.0.1:3000', 'maryland.localhost:3000']) {
    assert.doesNotThrow(() => requireHttpsForExternalHost({ headers: { host }, socket: { encrypted: false } }, false));
  }
  assert.doesNotThrow(() => requireHttpsForExternalHost({ headers: { host: 'agency.example.gov' }, socket: { encrypted: true } }, false));
  assert.throws(
    () => requireHttpsForExternalHost({ headers: { host: 'agency.example.gov' }, socket: { encrypted: false } }, false),
    (error) => error.status === 403 && error.code === 'https_required',
  );
  assert.throws(
    () => requireHttpsForExternalHost({ headers: { host: 'agency.example.gov', 'x-forwarded-proto': 'https' }, socket: { encrypted: false } }, false),
    (error) => error.status === 403 && error.code === 'https_required',
  );
  assert.throws(
    () => requireHttpsForExternalHost({ headers: { host: 'agency.example.gov', 'x-forwarded-proto': 'http' }, socket: { encrypted: false } }, true),
    (error) => error.status === 403 && error.code === 'https_required',
  );
  assert.doesNotThrow(
    () => requireHttpsForExternalHost({ headers: { host: 'agency.example.gov', 'x-forwarded-proto': 'https, http' }, socket: { encrypted: false } }, true),
  );
});

test('POST /api/partner/records enforces HTTPS on external hosts according to trustProxy', async (t) => {
  const keys = generateKeyPairSync('ed25519');
  const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' });

  const untrusted = await startExternalTenantServer({ trustProxy: false });
  t.after(() => untrusted.close());
  const untrustedPlain = await sendHttp(untrusted.port, untrusted.hostname, '/api/partner/records', {
    method: 'POST',
    body: signedRecord(keys.privateKey, { recordId: 'tls-rec-1' }),
  });
  assert.equal(untrustedPlain.status, 403);
  assert.equal(untrustedPlain.json.error, 'https_required');

  const untrustedSpoofed = await sendHttp(untrusted.port, untrusted.hostname, '/api/partner/records', {
    method: 'POST',
    headers: { 'x-forwarded-proto': 'https' },
    body: signedRecord(keys.privateKey, { recordId: 'tls-rec-2' }),
  });
  assert.equal(untrustedSpoofed.status, 403);
  assert.equal(untrustedSpoofed.json.error, 'https_required');

  const trusted = await startExternalTenantServer({ agencyId: 'partner-tls-proxy', hostname: 'partner-proxy.example.test', trustProxy: true });
  t.after(() => trusted.close());
  const login = await sendHttp(trusted.port, trusted.hostname, '/api/auth/signin', {
    method: 'POST',
    body: { username: 'admin', password: TEST_PASSWORD },
  });
  assert.equal(login.status, 200);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  const registered = await sendHttp(trusted.port, trusted.hostname, '/api/admin/partners', {
    method: 'POST',
    cookie,
    body: { id: 'pantry-tls', name: 'TLS Pantry', partnerType: 'volunteer_site', publicKeyPem },
  });
  assert.equal(registered.status, 201, registered.text);
  const consented = await sendHttp(trusted.port, trusted.hostname, '/api/consents', {
    method: 'POST',
    cookie,
    body: { personId: 'person-tls-1', partnerId: 'pantry-tls' },
  });
  assert.equal(consented.status, 201, consented.text);

  const trustedPlain = await sendHttp(trusted.port, trusted.hostname, '/api/partner/records', {
    method: 'POST',
    body: signedRecord(keys.privateKey, { recordId: 'tls-rec-3' }),
  });
  assert.equal(trustedPlain.status, 403);
  assert.equal(trustedPlain.json.error, 'https_required');

  const trustedHttps = await sendHttp(trusted.port, trusted.hostname, '/api/partner/records', {
    method: 'POST',
    headers: { 'x-forwarded-proto': 'https' },
    body: signedRecord(keys.privateKey, { recordId: 'tls-rec-4' }),
  });
  assert.equal(trustedHttps.status, 201);
});
