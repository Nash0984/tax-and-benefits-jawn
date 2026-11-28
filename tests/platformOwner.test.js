import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPlatformOwner, openPlatformDatabase, PLATFORM_ACCESS_MS } from '../src/platform/platformOwner.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const OWNER = 'user_PlatformOwner';

test('platform ownership persists in its private store without copying agency memberships', () => {
  const directory = mkdtempSync(join(tmpdir(), 'platform-persistence-'));
  const path = join(directory, 'platform.db');
  let db;
  try {
    db = openPlatformDatabase(path);
    let service = createPlatformOwner({ db });
    const setup = service.issueSetup();
    service.claim({ code: setup.code }, OWNER);
    service.updateContactCenterProvider({ channel: 'sms', providerId: 'twilio' }, OWNER);
    const firstId = service.ownerForClerk(OWNER).id;
    db.close();
    db = openPlatformDatabase(path);
    service = createPlatformOwner({ db });
    assert.equal(service.hasOwner(), true);
    assert.equal(service.ownerForClerk(OWNER).id, firstId);
    assert.deepEqual(service.listContactCenterProviders(OWNER).selections, { sms: 'twilio' });
    assert.throws(() => service.issueSetup(), { code: 'platform_owner_already_set' });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='staff_users'").get().n, 0);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(verifyAuditLog(db).ok, true);
  } finally {
    db?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

async function fixture(t) {
  let time = Date.parse('2026-11-06T15:00:00Z');
  const clock = () => new Date(time);
  const control = openPlatformDatabase(':memory:');
  const platform = createPlatformOwner({ db: control, clock });
  const app = await startTestServer({ signedIn: false, multiAgency: true, staffAuthMode: 'clerk', platformOwner: platform, clock });
  let identity = null;
  // Test-only equivalent of the gateway's verified Clerk identity, never an HTTP header.
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  t.after(async () => { await app.close(); control.close(); });
  return {
    ...app, control, platform,
    identity: (id) => { identity = id; },
    advance: (ms) => { time += ms; },
    claim() { const setup = platform.issueSetup(); platform.claim({ code: setup.code }, OWNER); identity = OWNER; },
    async enter(agencyId = 'synthetic-alt', reasonCode = 'configuration', cookie) {
      const response = await app.call('/api/platform/access', { method: 'POST', body: { agencyId, reasonCode }, as: cookie });
      assert.equal(response.status, 201, response.text);
      return { ...response, cookie: response.headers.get('set-cookie').split(';')[0] };
    },
  };
}

test('platform bootstrap requires a private, expiring, replaced, once-only code plus Clerk identity', async (t) => {
  const app = await fixture(t);
  const old = app.platform.issueSetup();
  const setup = app.platform.issueSetup();
  assert.equal(app.control.prepare('SELECT code_hash FROM platform_setup').get().code_hash.includes(setup.code), false);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: setup.code }, headers: { 'x-clerk-user-id': OWNER } })).status, 401);
  app.identity(OWNER);
  assert.equal((await app.call('/api/platform/session')).json.isPlatformOwner, false);
  assert.deepEqual((await app.call('/api/platform/session')).json.agencies, []);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: old.code } })).status, 401);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: setup.code, role: 'admin' } })).status, 400);
  app.advance(30 * 60000);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: setup.code } })).status, 401);
  const fresh = app.platform.issueSetup();
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: fresh.code } })).status, 201);
  assert.equal(app.control.prepare('SELECT COUNT(*) AS n FROM platform_setup').get().n, 0);
  assert.equal((await app.call('/api/platform/claim-owner', { method: 'POST', body: { code: fresh.code } })).status, 409);
  assert.throws(() => app.platform.issueSetup(), { code: 'platform_owner_already_set' });
  const audit = app.control.prepare('SELECT details_json, actor FROM audit_log').all();
  assert.equal(JSON.stringify(audit).includes(fresh.code), false);
  assert.equal(JSON.stringify(audit).includes(OWNER), false);
});

test('only platform owner may list agencies, inspect history, or request reason-required access', async (t) => {
  const app = await fixture(t);
  app.claim();
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('tester', 'fixture').code }, 'user_AgencyAdmin');
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('worker', 'fixture').code }, 'user_AgencyWorker');
  for (const [identity, expected] of [[null, 401], ['user_AgencyAdmin', 403], ['user_AgencyWorker', 403], ['user_Stranger', 403]]) {
    app.identity(identity);
    const session = await app.call('/api/platform/session');
    assert.equal(session.json.isPlatformOwner, false);
    assert.deepEqual(session.json.agencies, []);
    assert.equal((await app.call('/api/platform/history')).status, expected);
    assert.equal((await app.call('/api/platform/access', { method: 'POST', body: { agencyId: 'synthetic-alt', reasonCode: 'configuration' } })).status, expected);
  }
  app.identity(OWNER);
  assert.equal((await app.call('/api/platform/session')).json.agencies.length, 10);
  assert.equal((await app.call('/api/cases')).json.error, 'platform_access_required');
  for (const body of [
    { agencyId: 'synthetic-alt' },
    { agencyId: '../outside', reasonCode: 'configuration' },
    { agencyId: 'synthetic-alt', reasonCode: 'free-form private case details' },
    { agencyId: 'synthetic-alt', reasonCode: 'configuration', isOwner: true },
  ]) assert.equal((await app.call('/api/platform/access', { method: 'POST', body })).status, 400);
  assert.equal((await app.call('/api/platform/access', {
    method: 'POST', body: { agencyId: 'synthetic-alt', reasonCode: 'configuration' }, headers: { origin: 'https://attacker.invalid' },
  })).status, 403);
});

test('platform owner can save auditable contact-provider preferences without enabling delivery', async (t) => {
  const app = await fixture(t);
  assert.equal((await app.call('/api/platform/contact-center-providers')).status, 401);
  app.identity('user_AgencyAdmin');
  assert.equal((await app.call('/api/platform/contact-center-providers')).status, 403);
  app.claim();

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
  const agencyAccess = await app.enter();
  const workspace = await app.call('/api/support', { as: agencyAccess.cookie });
  assert.equal(workspace.json.liveEnabled, false);
  assert.equal(workspace.json.communications.liveDeliveryEnabled, false);
  assert.equal(workspace.json.communications.contactCenter.liveCallsEnabled, false);
  assert.equal(workspace.json.liveContactApprovals.every((record) =>
    Object.values(record.approvals).every((approval) => approval.status === 'disabled')), true);
  const phone = await app.call('/api/support/interactions', {
    method: 'POST', as: agencyAccess.cookie,
    body: { channel: 'phone', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'phone_fixture' },
  });
  const practiceCall = await app.call(`/api/support/interactions/${phone.json.id}/calls`, {
    method: 'POST', as: agencyAccess.cookie, body: { action: 'start' },
  });
  assert.equal(practiceCall.json.call.state, 'practice_connected');
  const events = app.control.prepare("SELECT event, details_json FROM audit_log WHERE event='platform.contact_provider.selected'").all();
  assert.equal(events.length, 1);
  assert.deepEqual(JSON.parse(events[0].details_json), { channel: 'voice', providerId: 'bandwidth' });
  assert.equal(JSON.stringify(events).includes('must-not-be-accepted'), false);
  assert.equal(verifyAuditLog(app.control).ok, true);
});

test('audited owner access selects only its approved agency; ordinary users and other hosts cannot reuse it', async (t) => {
  const app = await fixture(t);
  app.claim();
  const access = await app.enter();
  assert.match(access.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Secure; Path=\/; Max-Age=900/);
  const session = await app.call('/api/session', { as: access.cookie });
  assert.equal(session.json.agencyId, 'synthetic-alt');
  assert.equal(session.json.user.isPlatformOwner, true);
  assert.equal(session.json.user.role, 'admin');
  assert.equal(session.json.platformAccess.reasonCode, 'configuration');
  assert.equal((await app.call('/api/admin/staff', { as: access.cookie })).status, 200);
  assert.equal((await app.call('/api/support', { as: access.cookie })).status, 200);
  const settings = (await app.call('/api/admin/ai-provider-settings', { as: access.cookie })).json;
  const updated = await app.call('/api/admin/ai-provider-settings', { as: access.cookie, method: 'PUT', body: {
    ...settings.policy, revision: settings.revision, clientReference: 'synthetic-owner-change',
  } });
  assert.equal(updated.status, 200);
  const initialBranding = (await app.call('/api/admin/agency-branding', { as: access.cookie })).json;
  const branded = await app.call('/api/admin/agency-branding', {
    as: access.cookie,
    method: 'PUT',
    body: {
      version: initialBranding.version,
      mode: 'white',
      agencyDisplayName: 'Pennsylvania Public Services',
      productName: 'Local Benefits',
      themeId: 'agency-colors-v1',
      primaryColor: '#005EA8',
      accentColor: '#FFBE2E',
      jawnAttribution: false,
      logoDataUrl: '',
    },
  });
  assert.equal(branded.status, 200, branded.text);
  assert.equal((await app.call('/api/session', { as: access.cookie })).json.branding.brandTitle,
    'Pennsylvania Public Services · Local Benefits');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM ai_provider_policy').get().n, 0);
  assert.equal(app.agencyDbs.get('synthetic-alt').prepare('SELECT COUNT(*) AS n FROM ai_provider_policy').get().n, 1);
  assert.equal(app.agencyDbs.get('synthetic-alt')
    .prepare('SELECT COUNT(*) AS n FROM agency_branding_versions').get().n, 2);
  assert.equal((await app.call('/api/cases', { as: access.cookie, headers: { host: 'synthetic-alt.localhost' } })).status, 403);
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('tester', 'fixture').code }, 'user_LocalAdmin');
  app.identity('user_LocalAdmin');
  const ordinary = await app.call('/api/session', { as: access.cookie, headers: { 'x-agency-id': 'synthetic-alt' } });
  assert.equal(ordinary.json.agencyId, 'synthetic-demo');
  assert.equal(ordinary.json.user.username, 'tester');
  assert.notEqual(ordinary.json.user.isPlatformOwner, true);
  app.identity('user_Attacker');
  assert.equal((await app.call('/api/cases', { as: access.cookie, headers: { 'x-platform-owner': 'true', 'x-agency-id': 'synthetic-alt' } })).status, 403);
  app.identity(OWNER);
  assert.equal((await app.call('/api/session', { headers: { 'x-agency-id': 'synthetic-alt' } })).json.agencyId, 'synthetic-demo');
});

test('owner invitations use the selected agency branding and keep grants in that agency store', async (t) => {
  const app = await fixture(t);
  app.claim();

  async function setBranding(access, branding) {
    const current = await app.call('/api/admin/agency-branding', { as: access.cookie });
    assert.equal(current.status, 200, current.text);
    const updated = await app.call('/api/admin/agency-branding', {
      as: access.cookie,
      method: 'PUT',
      body: {
        version: current.json.version,
        mode: branding.mode,
        agencyDisplayName: branding.agencyDisplayName,
        productName: branding.productName,
        themeId: 'agency-colors-v1',
        primaryColor: '#005EA8',
        accentColor: '#FFBE2E',
        jawnAttribution: branding.jawnAttribution,
        logoDataUrl: '',
      },
    });
    assert.equal(updated.status, 200, updated.text);
  }

  async function invite(access, username, email) {
    const response = await app.call('/api/admin/staff', {
      as: access.cookie,
      method: 'POST',
      body: {
        username,
        displayName: `${username} Staff`,
        role: 'caseworker',
        inviteEmail: email,
        identityVerified: true,
      },
    });
    assert.equal(response.status, 201, response.text);
    assert.equal(response.json.invitation.sent, true);
    return app.sentStaffInvites.at(-1);
  }

  function assertGrantScoped(invitation, agencyId, otherAgencyId, username, email) {
    const agencyDb = app.agencyDbs.get(agencyId);
    const otherAgencyDb = app.agencyDbs.get(otherAgencyId);
    const user = agencyDb.prepare('SELECT id, role FROM staff_users WHERE username = ?').get(username);
    assert.ok(user, `${username} should be created in ${agencyId}`);
    assert.equal(user.role, 'caseworker');
    assert.equal(otherAgencyDb.prepare('SELECT 1 FROM staff_users WHERE username = ?').get(username), undefined);

    const codeHash = createHash('sha256').update(invitation.code).digest('hex');
    const link = agencyDb.prepare('SELECT user_id, code_hash, email_hash FROM staff_clerk_links WHERE user_id = ?').get(user.id);
    assert.equal(link?.code_hash, codeHash);
    assert.equal(link?.email_hash, createHmac('sha256', invitation.code).update(email).digest('hex'));
    assert.equal(otherAgencyDb.prepare('SELECT 1 FROM staff_clerk_links WHERE code_hash = ?').get(codeHash), undefined);
  }

  const pennsylvania = await app.enter('synthetic-alt', 'configuration');
  const pennsylvaniaBrand = {
    mode: 'white',
    agencyDisplayName: 'Pennsylvania Public Services',
    productName: 'Local Benefits',
    jawnAttribution: false,
  };
  await setBranding(pennsylvania, pennsylvaniaBrand);
  const pennsylvaniaInvite = await invite(
    pennsylvania, 'paownerinvite', 'paownerinvite@example.invalid',
  );
  assert.equal(pennsylvaniaInvite.email, 'paownerinvite@example.invalid');
  assert.equal(pennsylvaniaInvite.branding.agencyDisplayName, pennsylvaniaBrand.agencyDisplayName);
  assert.equal(pennsylvaniaInvite.branding.productName, pennsylvaniaBrand.productName);
  assert.equal(pennsylvaniaInvite.branding.mode, pennsylvaniaBrand.mode);
  assert.equal(pennsylvaniaInvite.branding.jawnAttribution, pennsylvaniaBrand.jawnAttribution);
  assertGrantScoped(
    pennsylvaniaInvite, 'synthetic-alt', 'synthetic-demo',
    'paownerinvite', 'paownerinvite@example.invalid',
  );

  const maryland = await app.enter('synthetic-demo', 'configuration', pennsylvania.cookie);
  const marylandBrand = {
    mode: 'cobrand',
    agencyDisplayName: 'Maryland Family Support',
    productName: 'Food and Family Support',
    jawnAttribution: true,
  };
  await setBranding(maryland, marylandBrand);
  const marylandInvite = await invite(
    maryland, 'mdownerinvite', 'mdownerinvite@example.invalid',
  );
  assert.equal(marylandInvite.email, 'mdownerinvite@example.invalid');
  assert.equal(marylandInvite.branding.agencyDisplayName, marylandBrand.agencyDisplayName);
  assert.equal(marylandInvite.branding.productName, marylandBrand.productName);
  assert.equal(marylandInvite.branding.mode, marylandBrand.mode);
  assert.equal(marylandInvite.branding.jawnAttribution, marylandBrand.jawnAttribution);
  assert.notEqual(marylandInvite.branding.agencyDisplayName, pennsylvaniaBrand.agencyDisplayName);
  assert.notEqual(marylandInvite.branding.productName, pennsylvaniaBrand.productName);
  assertGrantScoped(
    marylandInvite, 'synthetic-demo', 'synthetic-alt',
    'mdownerinvite', 'mdownerinvite@example.invalid',
  );
});

test('absolute access expiry, agency switching, and explicit exit revoke elevation but preserve platform ownership', async (t) => {
  const app = await fixture(t);
  app.claim();
  const first = await app.enter();
  const second = await app.enter('synthetic-demo', 'audit_review', first.cookie);
  assert.equal((await app.call('/api/cases', { as: first.cookie })).status, 403);
  assert.equal((await app.call('/api/session', { as: second.cookie })).json.agencyId, 'synthetic-demo');
  app.advance(PLATFORM_ACCESS_MS);
  assert.equal((await app.call('/api/cases', { as: second.cookie })).status, 403);
  assert.equal((await app.call('/api/platform/session', { as: second.cookie })).json.isPlatformOwner, true);
  const third = await app.enter();
  const ended = await app.call('/api/platform/exit', { method: 'POST', body: {}, as: third.cookie });
  assert.equal(ended.status, 200);
  assert.match(ended.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await app.call('/api/cases', { as: third.cookie })).status, 403);
});

test('elevated invitation delivery uses the selected agency sender without granting sender approval', async (t) => {
  const app = await fixture(t);
  app.claim();
  const access = await app.enter('synthetic-alt');
  const settingsPath = '/api/admin/staff-invitation-sender';
  const settings = (await app.call(settingsPath, { as: access.cookie })).json;
  assert.equal(settings.identity.fromEmail, 'invitations@synthetic-alt.example.invalid');
  assert.equal(settings.canEdit, false);
  assert.equal(settings.canApprove, false);
  assert.equal((await app.call(`${settingsPath}/approval`, {
    as: access.cookie, method: 'POST', body: { version: settings.version, approve: false },
  })).status, 403);
  const response = await app.call('/api/admin/staff', {
    as: access.cookie,
    method: 'POST',
    body: { username: 'alternateinvite', displayName: 'Other Agency Staff', role: 'caseworker',
      inviteEmail: 'alternateinvite@example.invalid', identityVerified: true },
  });
  assert.equal(response.status, 201, response.text);
  assert.equal(app.sentStaffInvites.length, 1);
  assert.equal(app.sentStaffInvites[0].agencyId, 'synthetic-alt');
  assert.deepEqual(app.sentStaffInvites[0].identity, settings.identity);
  assert.equal(app.db.prepare("SELECT id FROM staff_users WHERE username = 'alternateinvite'").get(), undefined);
});

test('agency administrators cannot disable, demote, relink, reset, or claim the internal platform membership', async (t) => {
  const app = await fixture(t);
  app.claim();
  await app.enter();
  const altDb = app.agencyDbs.get('synthetic-alt');
  const auth = createStaffAuth({ db: altDb });
  const internal = altDb.prepare('SELECT * FROM staff_users WHERE platform_owner_id IS NOT NULL').get();
  assert.ok(internal);
  assert.equal(internal.password_hash, 'platform-only');
  assert.equal(internal.clerk_user_id, null);
  assert.equal(auth.listUsers().some((row) => row.id === internal.id), false);
  const actions = [
    () => auth.setDisabled(internal.username, true, 'agency admin'),
    () => auth.setDisabled(internal.username, false, 'agency admin'),
    () => auth.updateUser(internal.username, { displayName: 'Changed', role: 'caseworker' }, 'agency admin'),
    () => auth.resetPassword(internal.username, 'agency admin'),
    () => auth.issueClerkLink(internal.username, 'agency admin'),
    () => auth.assignOwner(internal.username, 'agency admin'),
  ];
  for (const action of actions) assert.throws(action, { code: 'platform_owner_protected' });
  assert.throws(() => auth.signIn(internal.username, TEST_PASSWORD), { code: 'sign_in_failed' });
  assert.throws(() => auth.setDisabled('tester', true, 'agency admin'), { code: 'last_admin' });
  assert.equal(app.platform.ownerForClerk(OWNER) !== null, true);
});

test('global ownership remains usable when the same identity has disabled agency access', async (t) => {
  const app = await fixture(t);
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('worker', 'fixture').code }, OWNER);
  app.staff.setDisabled('worker', true, 'fixture');
  app.claim();
  assert.equal((await app.call('/api/platform/session')).json.isPlatformOwner, true);
  const grant = await app.enter('synthetic-demo', 'staff_support');
  assert.equal((await app.call('/api/admin/staff', { as: grant.cookie })).status, 200);
  assert.equal(app.db.prepare("SELECT disabled_at FROM staff_users WHERE username='worker'").get().disabled_at !== null, true);
});

test('entry and protected requests are audited centrally and in the selected store without tokens or raw identities', async (t) => {
  const app = await fixture(t);
  app.claim();
  const access = await app.enter();
  assert.equal((await app.call('/api/cases', { as: access.cookie })).status, 403);
  const grant = await app.call('/api/admin/staff/worker/program-access', {
    as: access.cookie, method: 'PATCH', body: { programCode: 'SNAP', granted: true },
  });
  assert.equal(grant.status, 200, grant.text);
  const targetId = app.caseIdForAgency('synthetic-alt', '4826');
  await app.call(`/api/cases/${targetId}`, { as: access.cookie });
  await app.call('/api/admin/staff/missing/status', { as: access.cookie, method: 'POST', body: { disabled: true } });
  const alt = app.agencyDbs.get('synthetic-alt');
  for (const db of [app.control, alt]) {
    assert.equal(verifyAuditLog(db).ok, true);
    const events = db.prepare("SELECT event, actor, details_json FROM audit_log WHERE event LIKE 'platform.%'").all();
    assert.equal(events.some((row) => row.event === 'platform.agency_access.started'), true);
    assert.equal(events.some((row) => JSON.parse(row.details_json).status === 404), true);
    assert.equal(events.some((row) => JSON.parse(row.details_json).status === 200), true);
    assert.equal(events.some((row) => JSON.parse(row.details_json).caseId === targetId), true);
    const text = JSON.stringify(events);
    assert.equal(text.includes(access.cookie.split('=')[1]), false);
    assert.equal(text.includes(OWNER), false);
    assert.equal(text.includes('platform-owner:'), true);
  }
  const history = await app.call('/api/platform/history');
  assert.equal(history.status, 200);
  assert.equal(history.text.includes('clerk_id'), false);
  assert.equal(history.text.includes('token_hash'), false);
});

test('broken audit trails deny elevated operations without disabling Clerk platform ownership', async (t) => {
  const app = await fixture(t);
  app.claim();
  const access = await app.enter();
  app.agencyDbs.get('synthetic-alt').prepare("UPDATE audit_log SET actor='tampered' WHERE seq=1").run();
  const blocked = await app.call('/api/cases', { as: access.cookie });
  assert.equal(blocked.status, 503);
  assert.equal(blocked.json.error, 'platform_audit_unavailable');
  assert.equal((await app.call('/api/platform/session')).json.isPlatformOwner, true);
  assert.equal((await app.call('/api/platform/access', { method: 'POST', body: { agencyId: 'synthetic-alt', reasonCode: 'incident_response' } })).status, 503);
  const healthy = await app.enter('synthetic-demo', 'incident_response');
  assert.equal((await app.call('/api/admin/staff', { as: healthy.cookie })).status, 200);
});

test('owner overview reports app checks and agencies still missing a manager', async (t) => {
  const app = await fixture(t);
  for (const [identity, expected] of [[null, 401], ['user_Stranger', 403]]) {
    app.identity(identity);
    assert.equal((await app.call('/api/platform/overview')).status, expected);
  }
  app.claim();
  const response = await app.call('/api/platform/overview');
  assert.equal(response.status, 200, response.text);
  const { asOf, checks, nextSteps } = response.json;
  assert.equal(asOf, '2026-11-06');
  assert.deepEqual(checks.map((check) => check.id), ['database', 'rules', 'sign-in']);
  assert.equal(checks.every((check) => check.ok && typeof check.detail === 'string'), true, JSON.stringify(checks));
  assert.match(checks.find((check) => check.id === 'rules').detail, /snap-fy2027/);
  const session = (await app.call('/api/platform/session')).json;
  const missing = session.agencies.filter((agency) => !agency.ownerConfigured).map((agency) => agency.agencyId).sort();
  const listed = (nextSteps[0]?.agencies ?? []).map((agency) => agency.agencyId).sort();
  assert.deepEqual(listed, missing);
  if (missing.length) assert.match(nextSteps[0].command, /setup-owner --agency/);
  assert.equal(JSON.stringify(response.json).includes(OWNER), false, 'The overview never echoes the owner identity');
});
