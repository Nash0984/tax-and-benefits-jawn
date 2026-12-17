import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyPostgresAuditLog } from '../src/audit/postgresAuditLog.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

const OWNER = 'user_PlatformOwner';

test('platform ownership persists in PostgreSQL without copying agency memberships', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(fixture.close);
  const service = fixture.platform;
  const setup = await service.issueSetup();
  await service.claim({ code: setup.code }, OWNER);
  await service.updateContactCenterProvider({ channel: 'sms', providerId: 'twilio' }, OWNER);
  const firstId = (await service.ownerForClerk(OWNER)).id;
  assert.equal(await service.hasOwner(), true);
  assert.equal((await service.ownerForClerk(OWNER)).id, firstId);
  assert.deepEqual((await service.listContactCenterProviders(OWNER)).selections, { sms: 'twilio' });
  await assert.rejects(service.issueSetup(), { code: 'platform_owner_already_set' });
  const { rows: staffTables } = await fixture.pool.query(
    "SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'staff_users'",
    [fixture.schemaName],
  );
  assert.equal(staffTables[0].count, 0);
  assert.equal((await verifyPostgresAuditLog(fixture.pool)).ok, true);
});

async function fixture(t) {
  let time = Date.parse('2026-11-06T15:00:00Z');
  const clock = () => new Date(time);
  const control = await createPostgresPlatformFixture({ clock });
  const platform = control.platform;
  const app = await startTestServer({ signedIn: false, multiAgency: true, staffAuthMode: 'clerk', platformOwner: platform, clock });
  let identity = null;
  // Test-only equivalent of the gateway's verified Clerk identity, never an HTTP header.
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  t.after(async () => { await app.close(); await control.close(); });
  return {
    ...app, control: control.pool, platform,
    identity: (id) => { identity = id; },
    advance: (ms) => { time += ms; },
    async claim() { const setup = await platform.issueSetup(); await platform.claim({ code: setup.code }, OWNER); identity = OWNER; },
    async selectAgency(agencyId = 'synthetic-alt', cookie) {
      const response = await app.call('/api/platform/agency-context', { method: 'POST', body: { agencyId }, as: cookie });
      assert.equal(response.status, 200, response.text);
      return { ...response, cookie: response.headers.get('set-cookie').split(';')[0] };
    },
  };
}

test('platform bootstrap requires a private, expiring, replaced, once-only code plus Clerk identity', async (t) => {
  const app = await fixture(t);
  const old = await app.platform.issueSetup();
  const setup = await app.platform.issueSetup();
  const { rows: setupRows } = await app.control.query('SELECT code_hash FROM platform_setup');
  assert.equal(setupRows[0].code_hash.includes(setup.code), false);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: setup.code }, headers: { 'x-clerk-user-id': OWNER } })).status, 401);
  app.identity(OWNER);
  assert.equal((await app.call('/api/platform/session')).json.isPlatformOwner, false);
  assert.equal(Object.hasOwn((await app.call('/api/platform/session')).json, 'agencies'), false);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: old.code } })).status, 401);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: setup.code, role: 'admin' } })).status, 400);
  app.advance(30 * 60000);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: setup.code } })).status, 401);
  const fresh = await app.platform.issueSetup();
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: fresh.code } })).status, 201);
  const { rows: remainingSetup } = await app.control.query('SELECT COUNT(*)::int AS count FROM platform_setup');
  assert.equal(remainingSetup[0].count, 0);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: fresh.code } })).status, 409);
  await assert.rejects(app.platform.issueSetup(), { code: 'platform_owner_already_set' });
  const { rows: audit } = await app.control.query('SELECT details_json, actor FROM audit_log');
  assert.equal(JSON.stringify(audit).includes(fresh.code), false);
  assert.equal(JSON.stringify(audit).includes(OWNER), false);
});

test('only platform owners can list agencies, inspect history, or select an agency context', async (t) => {
  const app = await fixture(t);
  await app.claim();
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('tester', 'fixture').code }, 'user_AgencyAdmin');
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('worker', 'fixture').code }, 'user_AgencyWorker');
  for (const [identity, expected] of [[null, 401], ['user_AgencyAdmin', 403], ['user_AgencyWorker', 403], ['user_Stranger', 403]]) {
    app.identity(identity);
    const session = await app.call('/api/platform/session');
    assert.equal(session.json.isPlatformOwner, false);
    assert.equal(Object.hasOwn(session.json, 'agencies'), false);
    assert.equal((await app.call('/api/platform/agencies')).status, expected);
    assert.equal((await app.call('/api/platform/history')).status, expected);
    assert.equal((await app.call('/api/platform/agency-context', { method: 'POST', body: { agencyId: 'synthetic-alt' } })).status, expected);
  }
  app.identity(OWNER);
  assert.equal(Object.hasOwn((await app.call('/api/platform/session')).json, 'agencies'), false);
  const registry = await app.call('/api/platform/agencies');
  assert.equal(registry.status, 200);
  assert.equal(registry.json.total, 5);
  assert.deepEqual(registry.json.records.map((agency) => agency.legalName).sort(), [
    'Pennsylvania Department of Aging',
    'Pennsylvania Department of Health',
    'Pennsylvania Department of Human Services',
    'Pennsylvania Department of Labor & Industry',
    'Pennsylvania Department of Revenue',
  ].sort());
  assert.ok(registry.json.records.every((agency) => /^[0-9a-f-]{32,36}$/i.test(agency.agencyId)));
  assert.equal((await app.call('/api/cases')).status, 200, 'the configured host already supplies agency context');
  for (const body of [{}, { agencyId: '../outside' }, { agencyId: 'synthetic-alt', note: 'not accepted' }]) {
    assert.equal((await app.call('/api/platform/agency-context', { method: 'POST', body })).status, body.agencyId === '../outside' ? 404 : 400);
  }
  assert.equal((await app.call('/api/platform/agency-context', {
    method: 'POST', body: { agencyId: 'synthetic-alt' }, headers: { origin: 'https://attacker.invalid' },
  })).status, 403);
});

test('platform owner can save auditable contact-provider preferences without enabling delivery', async (t) => {
  const app = await fixture(t);
  assert.equal((await app.call('/api/platform/contact-center-providers')).status, 401);
  app.identity('user_AgencyAdmin');
  assert.equal((await app.call('/api/platform/contact-center-providers')).status, 403);
  await app.claim();

  const initial = await app.call('/api/platform/contact-center-providers');
  assert.equal(initial.status, 200);
  assert.equal(initial.json.scope, 'platform_default_selection_only');
  assert.equal(initial.json.channels.length, 7);
  assert.equal(initial.json.liveDeliveryEnabled, false);
  assert.equal(initial.json.liveCallingEnabled, false);
  assert.equal(initial.json.recordingEnabled, false);
  const voice = initial.json.channels.find((channel) => channel.id === 'voice');
  assert.equal(voice.selectedProviderId, 'telnyx');
  assert.equal(voice.options.find((option) => option.id === 'telnyx').appAdapter, 'Read-only account check only');
  assert.equal(voice.options.find((option) => option.id === 'telnyx').enablesContactCenter, false);

  assert.equal((await app.call('/api/platform/contact-center-providers', {
    method: 'PUT', body: { channel: 'voice', providerId: 'onesignal' },
  })).status, 400);
  assert.equal((await app.call('/api/platform/contact-center-providers', {
    method: 'PUT', body: { channel: 'voice', providerId: 'telnyx', apiKey: 'must-not-be-accepted' },
  })).status, 400);

  const saved = await app.call('/api/platform/contact-center-providers', {
    method: 'PUT', body: { channel: 'voice', providerId: 'bandwidth' },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.scope, 'platform_default_selection_only');
  assert.deepEqual(saved.json.selections, { voice: 'bandwidth' });
  const refreshed = await app.call('/api/platform/contact-center-providers');
  assert.equal(refreshed.json.channels.find((channel) => channel.id === 'voice').selectedProviderId, 'bandwidth');
  assert.equal(refreshed.json.liveDeliveryEnabled, false);
  assert.equal(refreshed.json.liveCallingEnabled, false);
  assert.equal(refreshed.json.recordingEnabled, false);
  const agencyAccess = await app.selectAgency();
  const workspace = await app.call('/api/support', { as: agencyAccess.cookie });
  assert.equal(workspace.status, 403);
  assert.equal(workspace.json.error, 'platform_owner_casework_only');
  const { rows: events } = await app.control.query("SELECT event, details_json FROM audit_log WHERE event='platform.contact_provider.selected'");
  assert.equal(events.length, 1);
  assert.deepEqual(JSON.parse(events[0].details_json), { channel: 'voice', providerId: 'bandwidth' });
  assert.equal(JSON.stringify(events).includes('must-not-be-accepted'), false);
  assert.equal((await verifyPostgresAuditLog(app.control)).ok, true);
});

test('platform owner uses a distinct direct-casework identity in an explicitly selected agency context', async (t) => {
  const app = await fixture(t);
  await app.claim();
  const access = await app.selectAgency();
  assert.match(access.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Secure; Path=\/;?$/);
  assert.doesNotMatch(access.headers.get('set-cookie'), /Max-Age=/);
  const session = await app.call('/api/session', { as: access.cookie });
  assert.equal(session.json.agencyId, 'synthetic-alt');
  assert.equal(session.json.user.isPlatformOwner, true);
  assert.equal(session.json.user.role, 'platform_owner');
  assert.equal(session.json.platformAgencyContext.agencyId, 'synthetic-alt');
  assert.equal((await app.call('/api/cases', { as: access.cookie })).status, 200);
  const admin = await app.call('/api/admin/staff', { as: access.cookie });
  assert.equal(admin.status, 403);
  assert.equal(admin.json.error, 'agency_administrator_required');
  assert.equal((await app.call('/api/admin/agency-branding', { as: access.cookie })).status, 403);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM ai_provider_policy').get().n, 0);
  assert.equal(app.agencyDbs.get('synthetic-alt').prepare('SELECT COUNT(*) AS n FROM ai_provider_policy').get().n, 0);
  assert.equal(app.agencyDbs.get('synthetic-alt')
    .prepare('SELECT COUNT(*) AS n FROM staff_users WHERE clerk_user_id=?').get(OWNER).n, 0);

  const second = await app.selectAgency('synthetic-demo', access.cookie);
  assert.equal((await app.call('/api/session', { as: second.cookie })).json.agencyId, 'synthetic-demo');
  assert.equal((await app.call('/api/cases', { as: second.cookie })).status, 200);
  const cleared = await app.call('/api/platform/agency-context', {
    method: 'DELETE', as: second.cookie,
  });
  assert.equal(cleared.status, 200);
  assert.match(cleared.headers.get('set-cookie'), /Max-Age=0/);

  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('tester', 'fixture').code }, 'user_LocalAdmin');
  app.identity('user_LocalAdmin');
  const ordinary = await app.call('/api/session', { as: access.cookie, headers: { 'x-agency-id': 'synthetic-alt' } });
  assert.equal(ordinary.json.agencyId, 'synthetic-demo');
  assert.equal(ordinary.json.user.username, 'tester');
  assert.notEqual(ordinary.json.user.isPlatformOwner, true);
  app.identity('user_Attacker');
  assert.equal((await app.call('/api/cases', { as: access.cookie, headers: { 'x-platform-owner': 'true', 'x-agency-id': 'synthetic-alt' } })).status, 403);
});

test('platform owners do not acquire agency administrator or invitation-sender permissions', async (t) => {
  const app = await fixture(t);
  await app.claim();
  const context = await app.selectAgency('synthetic-alt');
  assert.equal((await app.call('/api/admin/staff', { as: context.cookie })).status, 403);
  assert.equal((await app.call('/api/admin/staff-invitation-sender', { as: context.cookie })).status, 403);
  assert.equal((await app.call('/api/admin/ai-provider-settings', { as: context.cookie })).status, 403);
  assert.equal(app.agencyDbs.get('synthetic-alt')
    .prepare('SELECT COUNT(*) AS n FROM staff_users WHERE clerk_user_id=?').get(OWNER).n, 0);
  assert.equal((await app.platform.ownerForClerk(OWNER)) !== null, true);
});

test('platform owner casework remains separate from a disabled agency staff identity', async (t) => {
  const app = await fixture(t);
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('worker', 'fixture').code }, OWNER);
  app.staff.setDisabled('worker', true, 'fixture');
  await app.claim();
  assert.equal((await app.call('/api/platform/session')).json.isPlatformOwner, true);
  const context = await app.selectAgency('synthetic-demo');
  assert.equal((await app.call('/api/cases', { as: context.cookie })).status, 200);
  assert.equal((await app.call('/api/admin/staff', { as: context.cookie })).status, 403);
  assert.equal(app.db.prepare("SELECT disabled_at FROM staff_users WHERE username='worker'").get().disabled_at !== null, true);
});

test('platform owner casework is audited centrally and in the selected agency without raw identities', async (t) => {
  const app = await fixture(t);
  await app.claim();
  const access = await app.selectAgency();
  assert.equal((await app.call('/api/cases', { as: access.cookie })).status, 200);
  const targetId = app.caseIdForAgency('synthetic-alt', '4826');
  assert.equal((await app.call(`/api/cases/${targetId}`, { as: access.cookie })).status, 200);
  assert.equal((await app.call('/api/admin/staff/missing/status', {
    as: access.cookie, method: 'POST', body: { disabled: true },
  })).status, 403);
  const alt = app.agencyDbs.get('synthetic-alt');
  for (const db of [app.control, alt]) {
    const postgres = db === app.control;
    assert.equal(postgres ? (await verifyPostgresAuditLog(db)).ok : verifyAuditLog(db).ok, true);
    const events = postgres
      ? (await db.query("SELECT event, actor, details_json FROM audit_log WHERE event LIKE 'platform.%' ORDER BY seq")).rows
      : db.prepare("SELECT event, actor, details_json FROM audit_log WHERE event LIKE 'platform.%'").all();
    assert.equal(events.some((row) => row.event === 'platform.agency_casework.request'), true);
    assert.equal(events.some((row) => JSON.parse(row.details_json).status === 200), true);
    assert.equal(events.some((row) => JSON.parse(row.details_json).caseId === targetId), true);
    const text = JSON.stringify(events);
    assert.equal(text.includes('__Host-ivs_platform_agency'), false);
    assert.equal(text.includes(OWNER), false);
    assert.equal(text.includes('platform-owner:'), true);
  }
  const { rows: contextEvents } = await app.control.query("SELECT COUNT(*)::int AS count FROM audit_log WHERE event='platform.agency_context.selected'");
  assert.equal(contextEvents[0].count, 1);
  const history = await app.call('/api/platform/history');
  assert.equal(history.status, 200);
  assert.equal(history.text.includes('clerk_id'), false);
  assert.equal(history.text.includes('token_hash'), false);
});

test('broken audit trails deny owner casework without disabling platform ownership', async (t) => {
  const app = await fixture(t);
  await app.claim();
  const access = await app.selectAgency();
  app.agencyDbs.get('synthetic-alt').prepare("UPDATE audit_log SET actor='tampered' WHERE seq=1").run();
  const blocked = await app.call('/api/cases', { as: access.cookie });
  assert.equal(blocked.status, 503);
  assert.equal(blocked.json.error, 'platform_audit_unavailable');
  assert.equal((await app.call('/api/platform/session')).json.isPlatformOwner, true);
  const healthy = await app.selectAgency('synthetic-demo', access.cookie);
  assert.equal((await app.call('/api/cases', { as: healthy.cookie })).status, 200);
});

test('owner overview compares active agency services with the single registry', async (t) => {
  const app = await fixture(t);
  for (const [identity, expected] of [[null, 401], ['user_Stranger', 403]]) {
    app.identity(identity);
    assert.equal((await app.call('/api/platform/overview')).status, expected);
  }
  await app.claim();
  const response = await app.call('/api/platform/overview');
  assert.equal(response.status, 200, response.text);
  const { asOf, checks, nextSteps } = response.json;
  assert.equal(asOf, '2026-11-06');
  assert.deepEqual(checks.map((check) => check.id), ['agencies', 'database', 'rules', 'sign-in']);
  assert.equal(checks.every((check) => typeof check.detail === 'string'), true, JSON.stringify(checks));
  assert.equal(checks.find((check) => check.id === 'agencies').ok, false);
  assert.match(checks.find((check) => check.id === 'agencies').detail, /services without registry records/);
  assert.equal(checks.find((check) => check.id === 'database').ok, false);
  assert.equal(checks.find((check) => check.id === 'rules').ok, true);
  assert.equal(checks.find((check) => check.id === 'sign-in').ok, true);
  assert.match(checks.find((check) => check.id === 'rules').detail, /snap-fy2027/);
  assert.equal(nextSteps[0].id, 'agency-registry-link');
  assert.equal(JSON.stringify(response.json).includes(OWNER), false, 'The overview never echoes the owner identity');
});
