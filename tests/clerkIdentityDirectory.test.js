import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClerkIdentityDirectory } from '../src/platform/clerkIdentityDirectory.js';

function clerkUser(overrides = {}) {
  return {
    id: 'user_ExistingPerson',
    first_name: 'Alex',
    last_name: 'Rivera',
    username: null,
    primary_email_address_id: 'email_1',
    email_addresses: [{ id: 'email_1', email_address: 'alex@example.invalid' }],
    primary_phone_number_id: null,
    phone_numbers: [],
    banned: false,
    locked: false,
    ...overrides,
  };
}

function directoryWithUsers(users) {
  const requests = [];
  const directory = createClerkIdentityDirectory({
    secretKey: 'test-only-not-a-credential',
    fetchImpl: async (url, options) => {
      requests.push({ url: new URL(url), options });
      return new Response(JSON.stringify(users), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  return { directory, requests };
}

test('owner search uses Clerk’s user directory and returns only identity details needed for selection', async () => {
  const { directory, requests } = directoryWithUsers([clerkUser()]);
  const result = await directory.search('Alex Rivera');
  assert.deepEqual(result, {
    identities: [{
      id: 'user_ExistingPerson',
      displayName: 'Alex Rivera',
      primaryContact: { type: 'email', value: 'alex@example.invalid' },
      banned: false,
      locked: false,
    }],
    moreMatchesPossible: false,
  });
  assert.equal(requests[0].url.origin, 'https://api.clerk.com');
  assert.equal(requests[0].url.pathname, '/v1/users');
  assert.equal(requests[0].url.searchParams.get('query'), 'Alex Rivera');
  assert.equal(requests[0].url.searchParams.get('limit'), '25');
  assert.equal(requests[0].options.headers.authorization, 'Bearer test-only-not-a-credential');
  assert.equal(JSON.stringify(result).includes('email_addresses'), false);
  assert.equal(JSON.stringify(result).includes('private_metadata'), false);
});

test('owner search excludes current owners and reports when the result cap needs a narrower search', async () => {
  const users = Array.from({ length: 25 }, (_, index) => clerkUser({
    id: `user_Match${index}`,
    first_name: `Match${index}`,
    email_addresses: [],
    primary_email_address_id: null,
  }));
  const { directory } = directoryWithUsers(users);
  const result = await directory.search('Match', ['user_Match0']);
  assert.equal(result.identities.length, 24);
  assert.equal(result.identities.some((identity) => identity.id === 'user_Match0'), false);
  assert.equal(result.moreMatchesPossible, true);
});

test('owner search handles phone-only identities and refuses malformed search input', async () => {
  const { directory } = directoryWithUsers([clerkUser({
    first_name: null,
    last_name: null,
    username: null,
    primary_email_address_id: null,
    email_addresses: [],
    primary_phone_number_id: 'phone_1',
    phone_numbers: [{ id: 'phone_1', phone_number: '+15555550123' }],
  })]);
  const result = await directory.search('+15555550123');
  assert.deepEqual(result.identities[0], {
    id: 'user_ExistingPerson',
    displayName: 'Clerk account',
    primaryContact: { type: 'phone', value: '+15555550123' },
    banned: false,
    locked: false,
  });
  await assert.rejects(directory.search(' '), { code: 'invalid_identity_search' });
  await assert.rejects(directory.search('x'.repeat(121)), { code: 'invalid_identity_search' });
});

test('owner grant rechecks the selected identity and rejects missing or blocked Clerk accounts', async () => {
  const { directory } = directoryWithUsers([clerkUser()]);
  assert.equal((await directory.requireExistingUser('user_ExistingPerson')).id, 'user_ExistingPerson');

  const blocked = createClerkIdentityDirectory({
    secretKey: 'test-only-not-a-credential',
    fetchImpl: async () => new Response(JSON.stringify([clerkUser({ banned: true })]), { status: 200 }),
  });
  await assert.rejects(blocked.requireExistingUser('user_ExistingPerson'), { code: 'clerk_identity_unavailable' });

  const missing = createClerkIdentityDirectory({
    secretKey: 'test-only-not-a-credential',
    fetchImpl: async () => new Response('[]', { status: 200 }),
  });
  await assert.rejects(missing.requireExistingUser('user_ExistingPerson'), { code: 'clerk_identity_not_found' });
});

test('Clerk directory configuration and responses fail explicitly without exposing provider details', async () => {
  const unconfigured = createClerkIdentityDirectory({ secretKey: '', fetchImpl: async () => assert.fail('must not call Clerk') });
  await assert.rejects(unconfigured.search('Alex'), { code: 'clerk_directory_unavailable' });

  const malformed = createClerkIdentityDirectory({
    secretKey: 'test-only-not-a-credential',
    fetchImpl: async () => new Response(JSON.stringify([{ id: 'bad' }]), { status: 200 }),
  });
  await assert.rejects(malformed.search('Alex'), { code: 'clerk_directory_response_invalid' });
});
