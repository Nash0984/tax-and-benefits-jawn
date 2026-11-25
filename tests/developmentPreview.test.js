import test from 'node:test';
import assert from 'node:assert/strict';
import { openPlatformDatabase } from '../src/platform/platformOwner.js';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { createDevelopmentPreviewStorage, DEVELOPMENT_SCOPE_COOKIE } from '../src/server/developmentPreview.js';
import { startTestServer } from './helpers/startTestServer.js';

test('preview contexts expire and are bound to host and authenticated identity', () => {
  const db = openPlatformDatabase(':memory:');
  let instant = Date.parse('2026-11-06T15:00:00Z');
  const storage = createDevelopmentPreviewStorage({ db, clock: () => new Date(instant) });
  try {
    const token = storage.create('california-demo', 'preview.example.com', 'user_First');
    assert.equal(storage.read(token, 'preview.example.com', 'user_First'), 'california-demo');
    assert.equal(storage.read(token, 'other.example.com', 'user_First'), null);
    assert.equal(storage.read(token, 'preview.example.com', 'user_Second'), null);
    assert.equal(storage.read(`${token}x`, 'preview.example.com', 'user_First'), null);
    instant += 60 * 60 * 1000 + 1;
    assert.equal(storage.read(token, 'preview.example.com', 'user_First'), null);
  } finally { db.close(); }
});

test('shared preview selection never grants staff access and verified staff stay in their own agency', async (t) => {
  const control = openPlatformDatabase(':memory:');
  const storage = createDevelopmentPreviewStorage({ db: control });
  const app = await startTestServer({
    signedIn: false, multiAgency: true, neutralEntry: true, preview: true,
    staffAuthMode: 'clerk', developmentPreviewStorage: storage,
  });
  t.after(async () => { await app.close(); control.close(); });
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  const entry = await app.call('/api/entry');
  assert.equal(entry.json.sharedPreview, true);
  assert.equal(entry.json.currentAgencyId, null);
  const selection = await app.call('/api/development/agency', {
    method: 'POST', body: { agencyId: 'california-demo' },
  });
  assert.equal(selection.status, 200);
  const cookie = selection.headers.get('set-cookie').split(';')[0];
  assert.match(cookie, new RegExp(`^${DEVELOPMENT_SCOPE_COOKIE}=`));
  const options = await app.call('/api/session', { as: cookie });
  assert.equal(options.json.agencyId, 'california-demo');
  assert.equal(options.json.user, null);
  assert.equal((await app.call('/api/cases', { as: cookie })).status, 401);
  assert.equal((await app.call('/api/admin/staff', { as: cookie })).status, 401);
  assert.equal((await app.call('/apply.html', { as: cookie })).status, 200);
  const staff = createStaffAuth({ db: app.agencyDbs.get('california-demo') });
  staff.createUser({ username: 'scoped', displayName: 'Scoped synthetic worker', role: 'caseworker', password: 'correct-horse-battery' }, 'synthetic test');
  const grant = staff.issueClerkLink('scoped', 'synthetic test');
  staff.linkClerkAccount({ code: grant.code }, 'user_Scoped');
  identity = 'user_Scoped';
  const signedIn = await app.call('/api/session', { as: cookie });
  assert.equal(signedIn.json.agencyId, 'california-demo');
  assert.equal(signedIn.json.user.role, 'caseworker');
  assert.equal((await app.call('/api/cases')).status, 403, 'verified agency membership is not a program assignment');
  app.agencyDbs.get('california-demo').prepare(`INSERT INTO staff_program_assignments(agency_id,staff_id,program_code)
    SELECT 'california-demo',id,'SNAP' FROM staff_users WHERE username='scoped'`).run();
  assert.equal((await app.call('/api/cases')).status, 200);
  assert.equal((await app.call('/caseworker.html')).status, 200);
  assert.equal((await app.call('/api/admin/staff')).status, 403);
  assert.equal((await app.call('/api/development/agency', {
    method: 'POST', body: { agencyId: 'oregon-demo' },
  })).status, 403);
  assert.equal((await app.call('/api/session?agencyId=oregon-demo', {
    headers: { 'x-forwarded-host': 'oregon-demo.localhost' },
  })).json.agencyId, 'california-demo');
  const partnerDb = app.agencyDbs.get('california-demo');
  partnerDb.prepare(`INSERT INTO partners (id, name, partner_type, public_key_pem, status, registered_at)
    VALUES ('food-bank-ca', 'California Food Bank', 'volunteer_site', 'public-key', 'approved', '2026-01-01T00:00:00.000Z')`).run();
  partnerDb.prepare(`INSERT INTO partner_memberships
    (id, partner_id, clerk_user_id, display_name, status, invited_at, joined_at)
    VALUES ('partner-member-ca', 'food-bank-ca', 'user_Partner', 'Partner Staff', 'active',
      '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`).run();
  identity = 'user_Partner';
  const partnerSession = await app.call('/api/partner/session');
  assert.equal(partnerSession.json.agencyId, 'california-demo');
  assert.equal(partnerSession.json.partnerMemberships[0].partnerId, 'food-bank-ca');
  assert.equal((await app.call('/api/cases')).status, 403, 'partner access does not create staff access');
  identity = 'user_Unassigned';
  assert.equal((await app.call('/api/session', { as: cookie })).json.agencyId, null);
  assert.equal((await app.call('/api/cases', { as: cookie })).status, 403);
});

test('shared scope is unavailable without explicit development enablement', async (t) => {
  const app = await startTestServer({ signedIn: false, multiAgency: true, neutralEntry: true });
  t.after(() => app.close());
  assert.equal((await app.call('/api/entry')).json.sharedPreview, false);
  assert.equal((await app.call('/api/development/agency', {
    method: 'POST', body: { agencyId: 'california-demo' },
  })).status, 403);
});
