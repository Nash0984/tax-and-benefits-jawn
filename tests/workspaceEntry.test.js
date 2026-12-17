import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { createPostgresWorkspacePreferences } from '../src/auth/postgresWorkspacePreferences.js';
import { agencyEntryUrl } from '../src/server/routes/entryRoutes.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

async function fixture(t) {
  let time = Date.parse('2026-11-06T15:00:00Z');
  const clock = () => new Date(time);
  const fixture = await createPostgresPlatformFixture({ clock });
  const { pool, platform } = fixture;
  const preferences = createPostgresWorkspacePreferences({ pool });
  const app = await startTestServer({ signedIn: false, multiAgency: true, neutralEntry: true,
    staffAuthMode: 'clerk', platformOwner: platform, workspacePreferences: preferences, clock });
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  const host = 'maryland-demo.localhost';
  const altHost = 'pennsylvania-demo.localhost';
  const staff = createStaffAuth({ db: app.db, clock });
  staff.createUser({ username: 'backup', displayName: 'Synthetic backup administrator', role: 'admin', password: 'correct-horse-battery' }, 'fixture');
  staff.linkClerkAccount({ code: staff.issueClerkLink('tester', 'fixture').code }, 'user_First');
  staff.linkClerkAccount({ code: staff.issueClerkLink('worker', 'fixture').code }, 'user_Second');
  t.after(async () => { await app.close(); await fixture.close(); });
  return { ...app, pool, platform, preferences, staff, host, altHost,
    identify(id) { identity = id; }, advance(ms) { time += ms; },
    select(agencyId = 'synthetic-demo', selectedHost = host) {
      return app.call('/api/workspace/selection', { method: 'POST', headers: { host: selectedHost }, body: { agencyId } });
    },
  };
}

test('agency casework cannot be selected through a shared neutral-host session', async (t) => {
  const f = await fixture(t);
  const entry = await f.call('/api/entry');
  assert.equal(Object.hasOwn(entry.json, 'sharedPreview'), false);
  assert.equal(entry.json.agencies.some((agency) => Object.hasOwn(agency, 'previewEntry')), false);

  const removedRoute = await f.call('/api/development/agency', {
    method: 'POST', headers: { host: f.host }, body: { agencyId: 'synthetic-demo' },
  });
  assert.equal(removedRoute.status, 404);
  assert.equal(removedRoute.headers['set-cookie'], undefined);
  assert.equal((await f.call('/api/cases')).status, 403);
});

test('neutral entry is public, routes residents safely, and separates platform administrator from owner access', async (t) => {
  const f = await fixture(t);
  const home = await f.call('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /id="hero-title"/);
  assert.match(home.text, /href="\/programs\/"/);
  assert.match(home.text, /href="\/program-cases\.html\?applicant=1"/);
  assert.match(home.text, /href="\/apply\.html"/);
  assert.match(home.text, /Sign in with a resident account/);
  assert.match(home.text, /Signing in alone does not link every case/);
  assert.match(home.text, /application number and code for an existing SNAP application/);
  assert.match(home.text, /For an existing SNAP application/);
  assert.match(home.text, /Share pay information the agency requested/);
  assert.doesNotMatch(home.text, /SNAP income review/);
  assert.match(home.text, /case ID, person ID, and code for another program case/);
  assert.match(home.text, /agency named in your access message/);
  assert.match(home.text, /person ID and one-time access code/);
  assert.match(home.text, /href="\/resident"/);
  assert.match(home.text, /href="\/partner\.html"/);
  assert.match(home.text, /Agency staff and administrators/);
  assert.match(home.text, /Agency administrators also manage staff access/);
  assert.match(home.text, /Platform owner/);
  assert.match(home.text, /requires its own explicit grant/);
  assert.equal((await f.call('/home.html')).status, 200);
  const agencyHome = await f.call('/', { headers: { host: f.host } });
  assert.equal(agencyHome.status, 200);
  assert.match(agencyHome.text, /id="hero-title"/);
  assert.equal((await f.call('/programs/')).status, 200);
  assert.equal((await f.call('/staff-auth.html')).status, 200);
  assert.equal((await f.call('/platform-owner.html')).status, 200);
  assert.equal((await f.call('/caseworker.html')).status, 303);
  assert.equal((await f.call('/rule-evidence-guide.html')).status, 200);
  const fictionalDemo = await f.call('/rule-evidence-demo.json');
  assert.equal(fictionalDemo.status, 200);
  assert.match(fictionalDemo.headers.get('content-type'), /^application\/json/);
  assert.equal(fictionalDemo.json.example, 'fictional-threshold-and-residency');

  const apply = await f.call('/apply.html?application=4826');
  const applyLocation = new URL(apply.headers.get('location'), 'http://preview.test');
  assert.equal(apply.status, 303);
  assert.equal(applyLocation.searchParams.get('entry'), 'choose-agency');
  assert.equal(applyLocation.searchParams.get('next'), '/apply.html');
  assert.equal(apply.headers.get('location').includes('4826'), false);

  const resident = await f.call('/program-cases.html?applicant=1');
  const residentLocation = new URL(resident.headers.get('location'), 'http://preview.test');
  assert.equal(resident.status, 303);
  assert.equal(residentLocation.searchParams.get('next'), '/program-cases.html?applicant=1');
  const partner = await f.call('/partner.html?discard=this');
  const partnerLocation = new URL(partner.headers.get('location'), 'http://preview.test');
  assert.equal(partner.status, 303);
  assert.equal(partnerLocation.searchParams.get('next'), '/partner.html');

  f.identify('user_First');
  assert.match((await f.call('/')).text, /staff-auth-root/);
});

test('entry metadata follows current staff grants, real resident membership, and agency-scoped case-code sessions', async (t) => {
  const f = await fixture(t);
  const headers = { host: f.host };
  f.identify('user_First');
  const staff = (await f.call('/api/entry', { headers })).json;
  const session = (await f.call('/api/session', { headers })).json;
  assert.equal(staff.membership.role, 'admin');
  assert.deepEqual(staff.assignedProgramCodes, session.assignedProgramCodes);
  assert.deepEqual(staff.programs, session.programs);
  assert.equal(staff.qcFollowUp, session.qcFollowUp);
  assert.equal(staff.qcReleaseOperator, session.qcReleaseOperator);
  assert.equal(staff.residentAccount, false);

  f.identify('user_Resident');
  assert.equal((await f.call('/api/entry', { headers })).json.residentAccount, false,
    'a Clerk identity by itself is not a resident membership');
  assert.equal((await f.call('/api/resident/account', { method: 'POST', headers, body: {} })).status, 201);
  const resident = (await f.call('/api/entry', { headers })).json;
  assert.equal(resident.residentAccount, true);
  assert.equal(resident.membership, null, 'resident access must not be represented as a staff user');
  assert.equal(resident.personSignedIn, false);
  assert.deepEqual(resident.assignedProgramCodes, []);
  assert.equal((await f.call('/api/entry', { headers: { host: f.altHost } })).json.residentAccount, false);

  f.identify('user_First');
  const issued = await f.call('/api/admin/people/person-1/access-code', { method: 'POST', headers, body: {} });
  assert.equal(issued.status, 201);
  f.identify(null);
  const signed = await f.personSignIn('person-1', issued.json.code, f.host);
  assert.equal(signed.status, 200);
  const person = (await f.call('/api/entry', { headers, as: signed.cookie })).json;
  assert.equal(person.personSignedIn, true);
  assert.equal(person.membership, null);
  assert.equal(person.residentAccount, false);
  assert.equal(Object.hasOwn(person, 'personId'), false, 'entry needs a session indicator, not case or person details');
  assert.equal((await f.call('/api/entry', { headers: { host: f.altHost }, as: signed.cookie })).json.personSignedIn, false);
});

test('fresh entry is neutral; query, cookies and forwarded hosts cannot select Maryland', async (t) => {
  const f = await fixture(t);
  for (const headers of [{}, { 'x-forwarded-host': f.host, cookie: 'agencyId=synthetic-demo; ivs_session=old-browser-person' }]) {
    const session = await f.call('/api/session?agencyId=synthetic-demo', { headers });
    assert.equal(session.json.agencyId, null);
    assert.equal(session.json.user, null);
    assert.equal(session.json.branding, undefined);
    const entry = await f.call('/api/entry?agencyId=synthetic-demo', { headers });
    assert.equal(entry.json.currentAgencyId, null);
    assert.equal(entry.json.resume, null);
    assert.equal(entry.json.agencies.length, 10);
    assert.equal(JSON.stringify(entry.json).includes('household'), false);
    assert.equal((await f.call('/api/cases', { headers })).json.error, 'agency_scope_required');
  }
  assert.equal((await f.call('/apply.html')).status, 303);
  assert.equal((await f.call('/api/session', { headers: { host: f.host } })).json.agencyId, 'synthetic-demo');
  assert.equal((await f.call('/api/session', { headers: { host: f.altHost } })).json.agencyId, 'synthetic-alt');
});

test('a neutral hosted origin does not publish agency URLs without verified hostnames', async (t) => {
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    neutralEntry: true,
    neutralHostnames: ['preview.example.replit.dev'],
  });
  t.after(() => app.close());
  const entry = await app.call('/api/entry', { headers: { host: 'preview.example.replit.dev' } });
  assert.equal(entry.status, 200);
  assert.equal(entry.json.agencies.length, 10);
  assert.ok(entry.json.agencies.every((agency) => agency.url === null));
  assert.equal(entry.json.currentAgencyId, null);
});

test('personal explicit preference is host-bound, server-revalidated, and does not transfer between identities', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.select()).status, 401);
  f.identify('user_First');
  assert.equal((await f.select('synthetic-alt')).status, 400);
  assert.equal((await f.select('synthetic-alt', f.altHost)).status, 403);
  assert.equal((await f.select()).status, 200);
  const entry = await f.call('/api/entry');
  assert.equal(entry.json.resume.agencyId, 'synthetic-demo');
  assert.match(entry.json.resume.url, /^http:\/\/maryland-demo\.localhost:\d+\//);
  f.identify('user_Second');
  assert.equal((await f.call('/api/entry')).json.resume, null);
  f.identify(null);
  assert.equal((await f.call('/api/entry')).json.resume, null);
  f.identify('user_First');
  assert.equal((await f.call('/api/entry')).json.resume.agencyId, 'synthetic-demo');
  f.staff.setDisabled('tester', true, 'fixture');
  const revoked = await f.call('/api/entry');
  assert.equal(revoked.json.resume, null);
  assert.equal(revoked.json.preferenceStatus, 'unavailable');
  assert.equal((await f.select()).status, 403);
  f.staff.setDisabled('tester', false, 'fixture');
  assert.equal((await f.call('/api/entry')).json.resume, null, 'enabling does not resurrect a removed preference');
  const { rows } = await f.pool.query('SELECT * FROM workspace_preferences');
  assert.equal(JSON.stringify(rows).includes('user_'), false);
});

test('missing preferences, cross-origin writes, unavailable hosts, and forged subjects fail safely', async (t) => {
  const f = await fixture(t);
  f.identify('user_First');
  await f.preferences.set('user_First', 'deleted-agency');
  assert.equal((await f.call('/api/entry')).json.preferenceStatus, 'unavailable');
  const wrongOrigin = await f.call('/api/workspace/selection', { method: 'POST', headers: { host: f.host, origin: 'https://evil.invalid' }, body: { agencyId: 'synthetic-demo' } });
  assert.equal(wrongOrigin.status, 403);
  const forged = await f.call('/api/workspace/selection', { method: 'POST', headers: { host: f.host }, body: { agencyId: 'synthetic-demo', userId: 'user_Second' } });
  assert.equal(forged.status, 400);
  assert.equal(agencyEntryUrl({ hostnames: [f.host] }, { headers: { host: 'preview.example.replit.dev', 'x-forwarded-host': f.host } }), null);
  assert.equal(agencyEntryUrl({ hostnames: ['benefits.example.org'] }, { headers: { host: 'preview.example.replit.dev' } }), null);
  assert.equal(agencyEntryUrl({
    hostnames: ['maryland-demo.localhost'],
    verifiedHostnames: ['benefits.example.org'],
  }, { headers: { host: 'preview.example.replit.dev' } }), 'https://benefits.example.org/');
  assert.equal(agencyEntryUrl({
    hostnames: ['maryland-demo.localhost'],
    verifiedHostnames: ['benefits.example.org'],
  }, { headers: { host: 'localhost:5000' } }), 'http://maryland-demo.localhost:5000/');
});

test('neutral owner entry requires an explicit agency context without becoming an agency administrator', async (t) => {
  const f = await fixture(t);
  const setup = await f.platform.issueSetup();
  await f.platform.claim({ code: setup.code }, 'user_Owner');
  f.identify('user_Owner');
  assert.equal((await f.call('/')).status, 200);
  await f.preferences.set('user_Owner', 'synthetic-alt');
  assert.equal((await f.call('/api/entry')).json.resume, null);
  assert.equal((await f.call('/api/platform/session')).json.isPlatformOwner, true);
  const access = await f.call('/api/platform/agency-context', { method: 'POST', body: { agencyId: 'synthetic-alt' } });
  assert.equal(access.status, 200, access.text);
  const cookie = access.headers.get('set-cookie').split(';')[0];
  assert.equal((await f.call('/api/cases', { as: cookie })).status, 200);
  assert.equal((await f.call('/api/admin/staff', { as: cookie })).status, 403);
  assert.equal((await f.call('/caseworker.html', { as: cookie })).status, 200, 'A selected owner agency context opens the casework page');
  assert.equal((await f.call('/api/session', { as: cookie })).json.agencyId, 'synthetic-alt');
  assert.equal((await f.select()).status, 403);
  f.advance(60 * 60 * 1000);
  assert.equal((await f.call('/caseworker.html', { as: cookie })).status, 200, 'Agency context is not an expiring access grant');
  assert.equal((await f.call('/api/cases', { as: cookie })).status, 200);
  const cleared = await f.call('/api/platform/agency-context', { method: 'DELETE', as: cookie });
  assert.equal(cleared.status, 200);
  const clearedCookie = cleared.headers.get('set-cookie').split(';')[0];
  assert.equal((await f.call('/caseworker.html', { as: clearedCookie })).status, 303, 'Casework requires a selected agency after context is cleared');
  assert.equal((await f.call('/api/cases', { as: clearedCookie })).status, 409);
  assert.equal((await f.call('/api/entry', { as: clearedCookie })).json.resume, null);
  assert.equal((await f.call('/api/session', { as: clearedCookie })).json.agencyId, null);
});

test('resident Clerk identity remains on the public root without staff or owner access', async (t) => {
  const f = await fixture(t);
  f.identify('user_Resident');

  const root = await f.call('/');
  assert.equal(root.status, 200);
  assert.equal(root.headers.get('location'), null, 'authenticated root must not redirect away');
  assert.match(root.text, /staff-auth-root/);

  const entry = await f.call('/api/entry');
  assert.equal(entry.status, 200);
  assert.equal(entry.json.clerkSignedIn, true);
  assert.equal(entry.json.membership, null);
  assert.equal(entry.json.isPlatformOwner, false);
  assert.equal(entry.json.resume, null);

  const ownerSession = await f.call('/api/platform/session');
  assert.equal(ownerSession.json.isPlatformOwner, false);
  assert.equal((await f.call('/api/platform/agency-context', {
    method: 'POST',
    body: { agencyId: 'synthetic-demo' },
  })).status, 403);

  const scopedStaffApi = await f.call('/api/cases', { headers: { host: f.host } });
  assert.equal(scopedStaffApi.status, 403, 'a resident cannot read staff case APIs on an agency host');
  assert.equal(scopedStaffApi.json.error, 'staff_access_required');
  assert.equal((await f.call('/api/admin/staff', { headers: { host: f.host } })).status, 403);
});

test('switch account revokes local applicant/person sessions and clears every context cookie', async (t) => {
  const f = await fixture(t);
  const issued = f.staff.signIn('tester', 'correct-horse-battery');
  f.identify('user_First');
  const signout = await f.call('/api/entry/signout', { method: 'POST', body: {}, headers: { host: f.host }, as: `ivs_session=${issued.token}` });
  assert.equal(signout.status, 200, signout.text);
  assert.equal(f.staff.userForToken(issued.token), null);
  for (const name of ['ivs_session', 'ivs_person', 'ivs_applicant', '__Host-ivs_platform_agency']) {
    assert.ok(signout.headers.get('set-cookie').includes(`${name}=;`));
  }
  assert.equal((await f.call('/api/entry/signout', { method: 'POST', body: {} })).status, 200);
});
