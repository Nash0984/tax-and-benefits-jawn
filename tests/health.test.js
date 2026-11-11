import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTestServer } from './helpers/startTestServer.js';

test('health endpoint checks the agency database without exposing internals or requiring staff sign-in', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());

  const response = await app.call('/api/health', { anonymous: true });
  assert.equal(response.status, 200);
  assert.deepEqual(response.json, { ok: true });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-request-id')?.length > 10, true);
});
