import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError } from '../src/errors.js';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';
import { startTestServer } from './helpers/startTestServer.js';

const INITIAL_OWNER = 'user_PlatformOwner';
const ADDITIONAL_OWNER = 'user_AdditionalOwner';

function clerkIdentity(id, displayName) {
  return {
    id,
    displayName,
    primaryContact: { type: 'email', value: id === INITIAL_OWNER
      ? 'initial-owner@example.invalid' : 'additional-owner@example.invalid' },
    banned: false,
    locked: false,
  };
}

function testIdentityDirectory() {
  const identities = new Map([
    [INITIAL_OWNER, clerkIdentity(INITIAL_OWNER, 'Initial Owner')],
    [ADDITIONAL_OWNER, clerkIdentity(ADDITIONAL_OWNER, 'Additional Owner')],
  ]);
  const calls = { grants: [] };
  return {
    calls,
    async search(query, excludedIds) {
      return {
        identities: [...identities.values()].filter((identity) => !excludedIds.includes(identity.id)
          && identity.displayName.toLowerCase().includes(query.toLowerCase())),
        moreMatchesPossible: false,
      };
    },
    async findByIds(ids) {
      return ids.map((id) => identities.get(id)).filter(Boolean);
    },
    async requireExistingUser(id) {
      const identity = identities.get(id);
      if (!identity) throw new AppError(404, 'clerk_identity_not_found', 'That Clerk identity could not be found.');
      if (identity.banned || identity.locked) throw new AppError(409, 'clerk_identity_unavailable', 'That Clerk identity cannot sign in.');
      calls.grants.push(id);
      return identity;
    },
  };
}

test('only the initial owner can find existing Clerk identities, grant access, and revoke it', async (t) => {
  const control = openPlatformDatabase(':memory:');
  const platform = createPlatformOwner({ db: control });
  const identityDirectory = testIdentityDirectory();
  const app = await startTestServer({
    signedIn: false,
    staffAuthMode: 'clerk',
    platformOwner: platform,
    identityDirectory,
  });
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  t.after(async () => { await app.close(); control.close(); });

  assert.equal((await app.call('/api/platform/owners')).status, 401);
  identity = 'user_Unrelated';
  assert.equal((await app.call('/api/platform/owners')).status, 403);
  assert.equal((await app.call('/api/platform/owners/candidates?q=Additional')).status, 403);

  const setup = platform.issueSetup();
  platform.claim({ code: setup.code }, INITIAL_OWNER);
  identity = INITIAL_OWNER;
  const before = await app.call('/api/platform/owners');
  assert.equal(before.status, 200, before.text);
  assert.equal(before.json.maximumOwners, 3);
  assert.equal(before.json.owners.length, 1);
  assert.equal(before.json.owners[0].identity.displayName, 'Initial Owner');
  assert.equal(Object.hasOwn(before.json.owners[0], 'clerkUserId'), false);
  assert.equal(JSON.stringify(before.json).includes(INITIAL_OWNER), false);

  const search = await app.call('/api/platform/owners/candidates?q=Owner');
  assert.equal(search.status, 200, search.text);
  assert.deepEqual(search.json.identities.map((entry) => entry.id), [ADDITIONAL_OWNER]);

  assert.equal((await app.call('/api/platform/owners', {
    method: 'POST',
    body: { clerkUserId: ADDITIONAL_OWNER, role: 'admin' },
  })).status, 400);
  assert.deepEqual(identityDirectory.calls.grants, []);

  const grant = await app.call('/api/platform/owners', {
    method: 'POST',
    body: { clerkUserId: ADDITIONAL_OWNER },
  });
  assert.equal(grant.status, 201, grant.text);
  assert.deepEqual(grant.json, { granted: true, ownerCount: 2 });
  assert.deepEqual(identityDirectory.calls.grants, [ADDITIONAL_OWNER]);

  const after = await app.call('/api/platform/owners');
  assert.equal(after.json.owners.length, 2);
  const additional = after.json.owners.find((owner) => !owner.isInitialOwner);
  assert.equal(additional.identity.displayName, 'Additional Owner');
  assert.equal(JSON.stringify(after.json).includes(ADDITIONAL_OWNER), false);

  identity = ADDITIONAL_OWNER;
  assert.equal((await app.call('/api/platform/owners')).status, 403);
  assert.equal((await app.call(`/api/platform/owners/${additional.id}`, { method: 'DELETE' })).status, 403);

  identity = INITIAL_OWNER;
  const revoke = await app.call(`/api/platform/owners/${additional.id}`, { method: 'DELETE' });
  assert.equal(revoke.status, 200, revoke.text);
  assert.equal(revoke.json.owners.length, 1);
  assert.equal(platform.ownerForClerk(ADDITIONAL_OWNER), null);
});
