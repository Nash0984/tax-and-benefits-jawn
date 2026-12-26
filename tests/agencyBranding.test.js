import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const ALPHA_HOST = 'synthetic-demo.localhost';
const BETA_HOST = 'synthetic-alt.localhost';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzZsAAAAASUVORK5CYII=';

function brandingUpdate(current, overrides = {}) {
  return {
    version: current.version,
    mode: current.mode,
    agencyDisplayName: current.agencyDisplayName,
    productName: current.productName,
    themeId: 'agency-colors-v1',
    primaryColor: current.primaryColor,
    accentColor: current.accentColor,
    jawnAttribution: current.jawnAttribution,
    logoDataUrl: current.logoDataUrl,
    ...overrides,
  };
}

test('agency branding supports every mode, keeps tenant settings separate, and audits revisions', async (t) => {
  const app = await startTestServer({ signedIn: false, multiAgency: true });
  t.after(() => app.close());
  const alphaAdmin = (await app.signIn('tester', TEST_PASSWORD, ALPHA_HOST)).cookie;
  const betaAdmin = (await app.signIn('tester', TEST_PASSWORD, BETA_HOST)).cookie;
  const alphaWorker = (await app.signIn('worker', TEST_PASSWORD, ALPHA_HOST)).cookie;
  const call = (host, path, options = {}) => app.call(path, {
    ...options,
    headers: { ...options.headers, host },
  });

  assert.equal((await call(ALPHA_HOST, '/api/admin/agency-branding', { anonymous: true })).status, 401);
  assert.equal((await call(ALPHA_HOST, '/api/admin/agency-branding', { as: alphaWorker })).status, 403);
  const initial = await call(ALPHA_HOST, '/api/admin/agency-branding', { as: alphaAdmin });
  assert.equal(initial.status, 200, initial.text);
  assert.equal(initial.json.mode, 'white');
  assert.equal(initial.json.version, 1);

  const baselineSession = await call(ALPHA_HOST, '/api/session', { anonymous: true });
  const baselineRules = await call(ALPHA_HOST, '/api/rules/tools/list_rule_sets', {
    method: 'POST', body: {}, as: alphaAdmin,
  });

  let saved = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(initial.json, {
      mode: 'jawn',
      agencyDisplayName: 'Alpha Public Services',
      productName: 'Food and Family Support',
      primaryColor: '#005EA8',
      accentColor: '#FFBE2E',
      jawnAttribution: false,
      logoDataUrl: PNG,
    }),
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.brandTitle, 'JAWN · Food and Family Support');
  assert.equal(saved.json.logoUrl, PNG);
  assert.equal(saved.json.version, 2);

  saved = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, { mode: 'cobrand', jawnAttribution: true }),
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.brandTitle, 'Alpha Public Services · Food and Family Support');
  assert.equal(saved.json.attributionText, 'Powered by JAWN');
  assert.equal(saved.json.version, 3);

  const cobrandVersion = saved.json.version;
  saved = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, { mode: 'white', jawnAttribution: false }),
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.brandName, 'Alpha Public Services');
  assert.equal(saved.json.attributionText, '');
  assert.equal(saved.json.logoUrl, PNG);
  assert.equal(JSON.stringify(saved.json).includes('JAWN'), false);
  assert.equal(saved.json.version, 4);

  const whiteSession = await call(ALPHA_HOST, '/api/session', { anonymous: true });
  assert.equal(whiteSession.json.branding.brandTitle, 'Alpha Public Services · Food and Family Support');
  assert.equal(whiteSession.json.agencyName, 'Alpha Public Services');
  assert.equal(JSON.stringify(whiteSession.json.branding).includes('JAWN'), false);
  assert.deepEqual(whiteSession.json.programs, baselineSession.json.programs);
  const residentSession = await call(ALPHA_HOST, '/api/person/session', { anonymous: true });
  assert.equal(residentSession.json.branding.brandTitle, 'Alpha Public Services · Food and Family Support');
  assert.equal(JSON.stringify(residentSession.json.branding).includes('JAWN'), false);
  assert.equal((await call(ALPHA_HOST, '/api/support', { as: alphaAdmin })).json.agencyName, 'Alpha Public Services');
  assert.equal((await call(ALPHA_HOST, '/api/entry', { anonymous: true })).json.agencies
    .find((item) => item.agencyId === 'synthetic-demo').displayName, 'Alpha Public Services');
  const rulesAfter = await call(ALPHA_HOST, '/api/rules/tools/list_rule_sets', {
    method: 'POST', body: {}, as: alphaAdmin,
  });
  assert.deepEqual(rulesAfter.json.ruleSets.map((item) => item.id), baselineRules.json.ruleSets.map((item) => item.id));

  const rejectedWhiteAttribution = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, { jawnAttribution: true }),
  });
  assert.equal(rejectedWhiteAttribution.status, 400);
  assert.equal((await call(ALPHA_HOST, '/api/admin/agency-branding', { as: alphaAdmin })).json.version, 4);

  const rejectedInvalidTheme = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, { primaryColor: '#FFFFFF' }),
  });
  assert.equal(rejectedInvalidTheme.status, 400);
  const rejectedOnGrayPages = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, { primaryColor: '#767676' }),
  });
  assert.equal(rejectedOnGrayPages.status, 400);
  assert.match(rejectedOnGrayPages.json.message, /too faint to read on the darkest part of the gray page/);
  const rejectedActiveContent = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, { logoDataUrl: 'data:image/svg+xml,<svg onload=alert(1)>' }),
  });
  assert.equal(rejectedActiveContent.status, 400);
  const oversizedLogoDimensions = Buffer.from(PNG.slice('data:image/png;base64,'.length), 'base64');
  oversizedLogoDimensions.writeUInt32BE(2049, 16);
  const rejectedOversizedDimensions = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, {
      logoDataUrl: `data:image/png;base64,${oversizedLogoDimensions.toString('base64')}`,
    }),
  });
  assert.equal(rejectedOversizedDimensions.status, 400);

  const staleWrite = await call(ALPHA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, { version: 2, productName: 'Stale overwrite' }),
  });
  assert.equal(staleWrite.status, 409);

  const forbiddenCrossAgencyWrite = await call(BETA_HOST, '/api/admin/agency-branding', {
    method: 'PUT', as: alphaAdmin,
    body: brandingUpdate(saved.json, { productName: 'Cross-agency overwrite' }),
  });
  assert.equal(forbiddenCrossAgencyWrite.status, 401);
  const betaIdentity = await call(BETA_HOST, '/api/session', { anonymous: true });
  assert.equal(betaIdentity.json.agencyId, 'synthetic-alt');
  assert.equal(betaIdentity.json.branding.mode, 'white');
  assert.equal(betaIdentity.json.branding.version, 1);
  assert.equal(betaIdentity.json.branding.agencyDisplayName, 'Pennsylvania Benefits Network (Development)');
  assert.notEqual(betaIdentity.json.branding.agencyDisplayName, whiteSession.json.branding.agencyDisplayName);

  const restored = await call(ALPHA_HOST, '/api/admin/agency-branding/restore', {
    method: 'POST', as: alphaAdmin, body: { version: cobrandVersion, expectedVersion: saved.json.version },
  });
  assert.equal(restored.status, 200, restored.text);
  assert.equal(restored.json.version, 5);
  assert.equal(restored.json.mode, 'cobrand');
  assert.equal(restored.json.attributionText, 'Powered by JAWN');

  const revisions = await call(ALPHA_HOST, '/api/admin/agency-branding/history', { as: alphaAdmin });
  assert.deepEqual(revisions.json.versions.map((item) => item.version), [5, 4, 3, 2, 1]);
  const auditRows = app.agencyDbs.get('synthetic-demo')
    .prepare("SELECT event, actor, details_json FROM audit_log WHERE event LIKE 'agency.branding.%' ORDER BY seq")
    .all();
  assert.equal(auditRows.length, 4);
  assert.ok(auditRows.every((row) => row.actor.startsWith('staff:')));
  assert.equal(JSON.stringify(auditRows).includes(PNG), false);
  assert.equal(verifyAuditLog(app.agencyDbs.get('synthetic-demo')).ok, true);
  assert.equal(app.agencyDbs.get('synthetic-alt')
    .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event LIKE 'agency.branding.%'").get().n, 0);
});

test('branding changes fail closed when the agency audit chain is damaged', async (t) => {
  const app = await startTestServer({ signedIn: true });
  t.after(() => app.close());
  app.db.prepare("UPDATE audit_log SET actor='tampered' WHERE seq=1").run();
  const current = await app.call('/api/admin/agency-branding');
  assert.equal(current.status, 200);
  const update = await app.call('/api/admin/agency-branding', {
    method: 'PUT',
    body: brandingUpdate(current.json, { productName: 'Should not activate' }),
  });
  assert.equal(update.status, 503);
  assert.equal(update.json.error, 'agency_audit_unavailable');
  assert.equal((await app.call('/api/admin/agency-branding')).json.version, 1);
});
