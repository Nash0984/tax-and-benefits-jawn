import assert from 'node:assert/strict';
import express from 'express';
import { createServer, request as httpRequest } from 'node:http';
import test from 'node:test';
import { createProxyServer } from 'httpxy';
import {
  CLERK_PROXY_PATH,
  createClerkProxyMiddleware,
  getClerkProxyHost,
} from '../src/server/clerkProxyMiddleware.js';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

function request({ port, path, method = 'GET', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest({ hostname: '127.0.0.1', port, path, method, headers }, (incoming) => {
      const chunks = [];
      incoming.on('data', (chunk) => chunks.push(chunk));
      incoming.on('end', () => resolve({
        status: incoming.statusCode,
        headers: incoming.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    outgoing.once('error', reject);
    outgoing.end(body);
  });
}

function localProxyFactory(port) {
  return (options) => {
    assert.equal(options.target, 'https://frontend-api.clerk.dev');
    assert.equal(options.changeOrigin, true);
    assert.equal(options.selfHandleResponse, true);
    return createProxyServer({
      ...options,
      target: `http://127.0.0.1:${port}`,
      agent: false,
    });
  };
}

test('Clerk proxy keeps the fixed FAPI target, forwards required headers and streams the response', async () => {
  let upstreamRequest;
  const upstream = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      upstreamRequest = {
        method: req.method,
        path: req.url,
        body: Buffer.concat(chunks).toString('utf8'),
        headers: req.headers,
      };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, body: upstreamRequest.body }));
    });
  });
  const upstreamPort = await listen(upstream);
  const app = express();
  app.use(CLERK_PROXY_PATH, createClerkProxyMiddleware({
    secretKey: 'fixture-clerk-secret-value',
    proxyFactory: localProxyFactory(upstreamPort),
  }));
  const server = createServer(app);
  const port = await listen(server);

  try {
    const body = '{"session":"synthetic"}';
    const result = await request({
      port,
      path: `${CLERK_PROXY_PATH}/v1/client?test=1`,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(body)),
        'x-forwarded-host': 'benefits.example, internal.example',
        'x-forwarded-proto': 'https',
        'x-forwarded-for': '203.0.113.5, 10.0.0.1',
      },
      body,
    });

    assert.equal(upstreamRequest.method, 'POST');
    assert.equal(upstreamRequest.path, '/v1/client?test=1');
    assert.equal(upstreamRequest.body, body);
    assert.equal(upstreamRequest.headers['clerk-secret-key'], 'fixture-clerk-secret-value');
    assert.equal(upstreamRequest.headers['clerk-proxy-url'], 'https://benefits.example/api/__clerk');
    assert.equal(upstreamRequest.headers['x-forwarded-for'], '203.0.113.5');
    assert.equal(result.status, 200);
    assert.deepEqual(JSON.parse(result.body), { ok: true, body });
    assert.equal(result.headers['transfer-encoding'], undefined);
    assert.equal(result.headers['content-length'], String(Buffer.byteLength(result.body)));
  } finally {
    await Promise.all([close(server), close(upstream)]);
  }
});

test('Clerk proxy errors return a bodyless 502 without leaking upstream error text', async () => {
  const app = express();
  app.use(CLERK_PROXY_PATH, createClerkProxyMiddleware({
    secretKey: 'fixture-clerk-secret-value',
    proxyFactory: localProxyFactory(1),
  }));
  const server = createServer(app);
  const port = await listen(server);

  try {
    const result = await request({ port, path: `${CLERK_PROXY_PATH}/v1/client` });
    assert.equal(result.status, 502);
    assert.equal(result.body, '');
    assert.equal(result.headers['content-length'], '0');
  } finally {
    await close(server);
  }
});

test('forwarded host selection uses the first trusted host and falls back to Host', () => {
  assert.equal(getClerkProxyHost({
    headers: { 'x-forwarded-host': 'agency.example, edge.example', host: 'internal.example' },
  }), 'agency.example');
  assert.equal(getClerkProxyHost({ headers: { host: 'agency.example' } }), 'agency.example');
});
