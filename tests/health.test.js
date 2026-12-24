import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '../src/observability/logger.js';
import { startTestServer } from './helpers/startTestServer.js';

test('health endpoint checks the agency database without exposing internals or requiring staff sign-in', async (t) => {
  const lines = [];
  const logger = createLogger({
    format: 'json',
    stdout: { write: (line) => lines.push(line) },
    stderr: { write: (line) => lines.push(line) },
  });
  const app = await startTestServer({ logger });
  t.after(() => app.close());

  const response = await app.call('/api/health?source=private-query-marker', { anonymous: true });
  assert.equal(response.status, 200);
  assert.deepEqual(response.json, { ok: true });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-request-id')?.length > 10, true);
  const requestEvent = lines
    .map((line) => JSON.parse(line))
    .findLast((event) => event.event === 'http.request.completed'
      && event.route.includes('api') && event.route.includes('health'));
  assert.equal(requestEvent.requestId, response.headers.get('x-request-id'));
  assert.equal(requestEvent.status, 200);
  assert.equal(requestEvent.outcome, 'completed');
  assert.equal(Number.isFinite(requestEvent.durationMs), true);
  assert.equal(lines.join('').includes('private-query-marker'), false);
});
