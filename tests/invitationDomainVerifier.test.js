import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createInvitationDomainVerifierClient } from '../src/messaging/invitationDomainVerifierClient.js';
import { createInvitationDomainVerifierService } from '../src/messaging/invitationDomainVerifierService.js';

const agencyId = 'synthetic-demo';
const binding = { domain: 'alpha.example', domainId: 'f36010a8-c16f-4adb-925f-5fac83f371b1' };
const otherId = 'b36010a8-c16f-4adb-925f-5fac83f371b1';
const token = 'test-only-verifier-credential-for-synthetic-agency';
const providerKey = 're_synthetic_verifier_fixture';
const options = { token, providerKey, allowlist: JSON.stringify({ [agencyId]: binding }) };
const url = 'https://domain-verifier.example';
const path = `/v1/invitation-domains/${agencyId}`;
const verified = { id: binding.domainId, name: binding.domain, status: 'verified', capabilities: { sending: 'enabled' } };
const evidence = { agencyId, ...binding, status: 'verified', sending: 'enabled' };

async function listen(t, fetchImpl) {
  const server = createInvitationDomainVerifierService({ ...options, fetchImpl });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}`;
}

test('only an authenticated request for an allowed agency reaches a fixed read-only provider endpoint', async (t) => {
  const outbound = [];
  const service = await listen(t, async (target, request) => {
    outbound.push([target, request]);
    return Response.json({ ...verified, privateProviderField: 'not shared' });
  });
  const headers = { authorization: `Bearer ${token}` };
  for (const [route, init, status] of [
    [path, {}, 401],
    [path, { headers: { authorization: `Bearer ${token.slice(0, -1)}x` } }, 401],
    [path, { headers, method: 'POST', body: '{}' }, 405],
    ['/domains', { headers }, 404],
    ['/v1/invitation-domains/synthetic-alt', { headers }, 404],
    [`${path}?domainId=${otherId}`, { headers }, 404],
  ]) {
    const response = await fetch(`${service}${route}`, init);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.ok((await response.json()).error);
  }
  assert.equal(outbound.length, 0);
  const response = await fetch(`${service}${path}`, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), evidence);
  assert.equal(outbound.length, 1);
  const [[target, request]] = outbound;
  assert.equal(target, `https://api.resend.com/domains/${binding.domainId}`);
  assert.equal(request.method, 'GET');
  assert.equal(request.redirect, 'error');
  assert.equal(request.cache, 'no-store');
  assert.equal(request.headers.authorization, `Bearer ${providerKey}`);
  assert.equal(request.body, undefined);
  assert.ok(request.signal instanceof AbortSignal);
});

test('the verifier rechecks provider state and refuses revocation, mismatches and outages without stale success', async (t) => {
  const providerResults = [
    Response.json(verified),
    Response.json({ ...verified, capabilities: { sending: 'disabled' } }),
    new Response(null, { status: 404 }),
    Response.json({ ...verified, status: 'temporary_failure' }),
    Response.json({ ...verified, name: 'child.alpha.example' }),
    Response.json({ ...verified, id: otherId }),
    Response.json({ ...verified, capabilities: {} }),
    new Response(null, { status: 403 }),
    new Response(null, { status: 429 }),
    new Response('invalid json'),
    null,
    Response.json(verified),
  ];
  const service = await listen(t, async () => {
    const result = providerResults.shift();
    if (!result) throw new Error('non-public provider detail');
    return result;
  });
  const client = createInvitationDomainVerifierClient({
    url, token, fetchImpl: async (target, request) => {
      assert.equal(target, `${url}${path}`);
      assert.equal(request.headers.authorization, `Bearer ${token}`);
      assert.equal(request.method, 'GET');
      assert.equal(request.cache, 'no-store');
      assert.equal(request.redirect, 'error');
      assert.equal(request.body, undefined);
      const response = await fetch(`${service}${path}`, request);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      if (!response.ok) assert.doesNotMatch(await response.clone().text(), /non-public|re_synthetic/);
      return response;
    },
  });
  assert.equal(await client(agencyId, binding), true);
  for (let i = 0; i < 10; i += 1) assert.equal(await client(agencyId, binding), false);
  assert.equal(await client(agencyId, binding), true);
  assert.deepEqual(providerResults, []);
});

test('the app independently rejects incorrect agency, domain, UUID and sending status in evidence', async () => {
  for (const change of [
    { agencyId: 'synthetic-alt' }, { domain: 'other.example' }, { domainId: otherId },
    { status: 'pending' }, { sending: 'disabled' }, { sending: undefined },
  ]) {
    const verify = createInvitationDomainVerifierClient({
      url, token, fetchImpl: async () => Response.json({ ...evidence, ...change }),
    });
    assert.equal(await verify(agencyId, binding), false);
  }
  const invalid = createInvitationDomainVerifierClient({
    url, token, fetchImpl: async () => { throw new Error('offline'); },
  });
  assert.equal(await invalid(agencyId, binding), false);
});

test('verifier configuration refuses insecure origins, missing credentials and shared domain bindings', () => {
  assert.equal(createInvitationDomainVerifierClient({ url: '', token: '' }), null);
  for (const origin of ['http://verifier.example', 'https://a:b@verifier.example', `${url}/path`, `${url}/?q=1`]) {
    assert.throws(() => createInvitationDomainVerifierClient({ url: origin, token }), /HTTPS origin/);
  }
  assert.throws(() => createInvitationDomainVerifierClient({ url, token: '' }), /separate service token/);
  for (const allowlist of [
    '{}', JSON.stringify({ [agencyId]: { ...binding, apiKey: providerKey } }),
    JSON.stringify({ [agencyId]: binding, other: { ...binding, domainId: otherId } }),
    JSON.stringify({ [agencyId]: binding, other: { ...binding, domain: 'other.example' } }),
  ]) {
    assert.throws(() => createInvitationDomainVerifierService({ ...options, allowlist }), /approved agency allowlist/);
  }
  assert.throws(() => createInvitationDomainVerifierService({ ...options, providerKey: '' }), /domain-read credential/);
});
