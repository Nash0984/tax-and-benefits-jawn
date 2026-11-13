import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTelnyxConnection } from '../src/messaging/telnyxConnection.js';
import { createCommunicationProviderStatus } from '../src/messaging/communicationProviderStatus.js';

test('Telnyx skips requests without a usable server credential and exposes no delivery methods', async () => {
  for (const key of [undefined, '', ' ', 'bad\r\nheader']) {
    let requests = 0;
    const connection = createTelnyxConnection({
      env: { TELNYX_API_KEY: key },
      fetchImpl: async () => { requests++; throw new Error('must not request'); },
    });
    assert.equal(await connection.check(), key?.includes('\r') ? 'configured_unverified' : 'not_configured');
    assert.equal(requests, 0);
    assert.deepEqual(Object.keys(connection), ['check']);
  }
});

test('Telnyx verifies account access with one bounded read-only request, discarding account data', async () => {
  const requests = [];
  let cancelled = 0;
  const service = createCommunicationProviderStatus({
    env: { TELNYX_API_KEY: 'fixture-key-not-a-credential' },
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return {
        ok: true, status: 200,
        body: { async cancel() { cancelled++; } },
        json() { throw new Error('account data must not be parsed'); },
      };
    },
  });
  const [first, second] = await Promise.all([service.overview(), service.overview()]);
  assert.equal(requests.length, 1);
  assert.equal(cancelled, 1);
  assert.equal(requests[0].url, 'https://api.telnyx.com/v2/phone_numbers?page%5Bsize%5D=1');
  assert.equal(requests[0].init.method, 'GET');
  assert.equal(requests[0].init.redirect, 'error');
  assert.equal(requests[0].init.headers.authorization, 'Bearer fixture-key-not-a-credential');
  assert.ok(requests[0].init.signal instanceof AbortSignal);
  assert.deepEqual(first, second);
  assert.equal(first.providers.sms.status, 'connected');
  assert.equal(first.providers.voice.status, 'connected');
  assert.equal(first.providers.sms.scope, 'account_access_only');
  for (const result of [first, second]) {
    assert.equal(result.liveDeliveryEnabled, false);
    assert.equal(result.liveCallingEnabled, false);
    assert.equal(result.contactCenter.liveCallsEnabled, false);
    assert.equal(result.callRecordingEnabled, false);
    assert.equal(result.callTranscriptionEnabled, false);
    for (const channel of Object.values(result.channelCapabilities)) {
      assert.equal(channel.authorization.liveDeliveryAuthorized, false);
    }
    assert.equal(JSON.stringify(result).includes('fixture-key'), false);
  }
  first.channelCapabilities.sms.authorization.liveDeliveryAuthorized = true;
  first.liveDeliveryEnabled = true;
  assert.equal(second.channelCapabilities.sms.authorization.liveDeliveryAuthorized, false);
  assert.equal((await service.overview()).liveDeliveryEnabled, false);
});

test('Telnyx handles restricted credentials, throttling, errors, timeouts and cached failures without leaking details', async () => {
  for (const [httpStatus, expected] of [[401, 'configured_unverified'], [403, 'configured_unverified'], [429, 'unavailable'], [500, 'unavailable'], [302, 'unavailable']]) {
    const connection = createTelnyxConnection({
      env: { TELNYX_API_KEY: 'fixture-key' },
      fetchImpl: async () => ({ ok: false, status: httpStatus, body: { async cancel() {} } }),
    });
    assert.equal(await connection.check(), expected);
  }
  let requests = 0;
  let now = 0;
  const service = createCommunicationProviderStatus({
    env: { TELNYX_API_KEY: 'fixture-key' }, clock: () => now, cacheMs: 60,
    fetchImpl: async () => { requests++; throw new Error('private provider details and credential'); },
  });
  assert.equal((await service.overview()).providers.voice.status, 'unavailable');
  assert.equal((await service.overview()).providers.voice.status, 'unavailable');
  assert.equal(requests, 1);
  now = 60;
  assert.equal((await service.overview()).providers.voice.status, 'unavailable');
  assert.equal(requests, 2);
  assert.equal(JSON.stringify(await service.overview()).includes('private provider'), false);
});
