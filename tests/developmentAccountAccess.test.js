import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/database/openDatabase.js';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { provisionDevelopmentAccounts } from '../src/seed/developmentAccounts.js';
import { registerDevelopmentAccountAccess } from '../src/platform/developmentAccountAccess.js';

const OWNER = 'user_ExistingPlatformOwner';
async function setup(t, { shared = true } = {}) {
  const db = openDatabase(':memory:');
  const control = openPlatformDatabase(':memory:');
  t.after(() => { db.close(); control.close(); });
  const owner = createPlatformOwner({ db: control });
  owner.claim({ code: owner.issueSetup().code }, OWNER);
  const identities = [];
  await provisionDevelopmentAccounts({
    db, agencyId: 'california-demo', secret: 'synthetic-test-only-domain-separation-material',
    clerk: { users: {
      getUserList: async ({ externalId }) => ({ data: identities.filter((user) => externalId.includes(user.externalId)) }),
      createUser: async (input) => {
        const user = { ...input, id: `user_Synthetic${identities.length}`,
          emailAddresses: input.emailAddress.map((emailAddress) => ({ emailAddress, verification: { status: 'verified' } })) };
        delete user.password;
        identities.push(user);
        return user;
      },
    } },
  });
  let issued = 0;
  const revoked = [];
  const issuer = {
    getUser: async (id) => identities.find((user) => user.id === id),
    issue: async (input) => {
      assert.equal(input.expiresInSeconds, 300);
      assert.ok(identities.some((user) => user.id === input.userId));
      issued += 1;
      return { id: `issued-${issued}`, token: `unit-only-single-use-credential-${issued}` };
    },
    revoke: async (id) => revoked.push(id),
  };
  const routes = new Map();
  registerDevelopmentAccountAccess({
    publicRoute: (method, path, handler) => routes.set(`${method} ${path}`, handler),
    readJson: async (request) => request.body,
    agencies: new Map([['california-demo', { db, agencyId: 'california-demo',
      profile: { environment: 'synthetic', displayName: 'California test agency' } }]]),
    platformOwner: owner, platformIdentity: (request) => owner.ownerForClerk(request.staffClerkId),
    isShared: () => shared, issuer,
  });
  const call = (method, path, subject = OWNER, body) =>
    routes.get(`${method} /api/platform/development/${path}`)(null, { staffClerkId: subject, body });
  return { db, control, owner, issuer, identities, revoked, call, issued: () => issued };
}

test('only the existing owner can repeatedly issue short-lived codes for provisioned agency roles, with paired audit', async (t) => {
  const fixture = await setup(t);
  for (const subject of [null, 'user_Synthetic0']) {
    await assert.rejects(fixture.call('GET', 'accounts', subject), { status: 403 });
    await assert.rejects(fixture.call('POST', 'sign-in', subject, { agencyId: 'california-demo', kind: 'caseworker' }), { status: 403 });
  }
  const list = await fixture.call('GET', 'accounts');
  assert.equal(list.body.agencies[0].accounts.length, 3);
  assert.equal(JSON.stringify(list.body).includes('clerk_id'), false);
  const body = { agencyId: 'california-demo', kind: 'caseworker' };
  const first = await fixture.call('POST', 'sign-in', OWNER, body);
  const second = await fixture.call('POST', 'sign-in', OWNER, body);
  assert.notEqual(first.body.code, second.body.code);
  assert.equal(first.headers['Cache-Control'], 'no-store');
  assert.ok(Date.parse(first.body.expiresAt) > Date.now());
  assert.ok(fixture.owner.ownerForClerk(OWNER));
  for (const db of [fixture.db, fixture.control]) {
    assert.equal(verifyAuditLog(db).ok, true);
    const events = db.prepare("SELECT event,details_json FROM audit_log WHERE event LIKE 'development.account_sign_in.%'").all();
    assert.equal(events.length, 4);
    assert.equal(JSON.stringify(events).includes(first.body.code), false);
  }
});

test('unprovisioned, disabled, mismatched and additional input cannot mint development credentials', async (t) => {
  const fixture = await setup(t);
  const body = { agencyId: 'california-demo', kind: 'caseworker' };
  await assert.rejects(fixture.call('POST', 'sign-in', OWNER, { ...body, userId: OWNER }), { status: 400 });
  await assert.rejects(fixture.call('POST', 'sign-in', OWNER, { ...body, kind: 'platform-owner' }), { status: 404 });
  fixture.identities.find((user) => user.privateMetadata.jawnDevelopment.kind === 'caseworker').privateMetadata = {};
  await assert.rejects(fixture.call('POST', 'sign-in', OWNER, body), { status: 409 });
  fixture.db.prepare("UPDATE staff_users SET disabled_at=? WHERE username='synthetic.admin'").run(new Date().toISOString());
  await assert.rejects(fixture.call('POST', 'sign-in', OWNER, { ...body, kind: 'administrator' }), { status: 404 });
  assert.equal(fixture.issued(), 0);
});

test('issuer errors and audit failure fail closed; an unaudited credential is revoked', async (t) => {
  const fixture = await setup(t);
  const body = { agencyId: 'california-demo', kind: 'caseworker' };
  const issue = fixture.issuer.issue;
  fixture.issuer.issue = async () => { throw new Error('Provider detail must not reach the caller'); };
  await assert.rejects(fixture.call('POST', 'sign-in', OWNER, body), { status: 503, message: 'Clerk could not issue a sign-in code. Try again.' });
  fixture.issuer.issue = issue;
  const record = fixture.owner.recordDevelopmentSignIn;
  fixture.owner.recordDevelopmentSignIn = (...args) => {
    if (args[2].state === 'issued') throw new Error('Synthetic audit failure');
    return record(...args);
  };
  await assert.rejects(fixture.call('POST', 'sign-in', OWNER, body), /Synthetic audit failure/);
  assert.deepEqual(fixture.revoked, ['issued-1']);
});

test('development code issuance is absent outside shared preview and in production', async (t) => {
  const outside = await setup(t, { shared: false });
  await assert.rejects(outside.call('GET', 'accounts'), { status: 404 });
  const fixture = await setup(t);
  const before = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    await assert.rejects(fixture.call('GET', 'accounts'), { status: 404 });
    await assert.rejects(fixture.call('POST', 'sign-in', OWNER, { agencyId: 'california-demo', kind: 'caseworker' }), { status: 404 });
  } finally {
    if (before === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = before;
  }
});
