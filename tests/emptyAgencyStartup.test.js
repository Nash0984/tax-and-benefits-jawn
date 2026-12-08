import assert from 'node:assert/strict';
import { request } from 'node:http';
import { once } from 'node:events';
import { after, test } from 'node:test';
import { resolve } from 'node:path';
import { createServer } from '../src/server/createServer.js';

const server = createServer({
  staffAuthMode: 'local',
  tenants: [],
  neutralHostnames: ['localhost'],
  publicDirectory: resolve('public'),
});

after(async () => {
  if (server.listening) {
    server.close();
    await once(server, 'close');
  }
});

test('an unconfigured platform serves neutral entry without creating an agency scope', async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const response = await new Promise((resolveResponse, reject) => {
    request({
      hostname: '127.0.0.1',
      port,
      path: '/api/entry',
      headers: { host: 'localhost' },
    }, (result) => {
      const chunks = [];
      result.on('data', (chunk) => chunks.push(chunk));
      result.on('end', () => resolveResponse({
        status: result.statusCode,
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
      }));
    }).on('error', reject).end();
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.agencies, []);
  assert.equal(response.body.currentAgencyId, null);
});
