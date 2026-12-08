import assert from 'node:assert/strict';
import { request } from 'node:http';
import { test } from 'node:test';
import { clerkContentSecurityPolicy } from '../src/server/clerkSecurity.js';
import { startTestServer } from './helpers/startTestServer.js';

function callHost(port, host, origin, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: '127.0.0.1', port, path: '/api/session', method,
      headers: { host, ...(origin ? { origin } : {}) },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

test('preview allows only the configured host and still rejects cross-site writes', async () => {
  const hostname = 'example.replit.dev';
  const app = await startTestServer({
    signedIn: false, neutralEntry: true, neutralHostnames: [hostname], preview: true,
  });
  try {
    assert.equal(await callHost(app.port, hostname), 200);
    assert.equal(await callHost(app.port, 'untrusted.example'), 403);
    assert.equal(await callHost(app.port, hostname, 'https://untrusted.example', 'POST'), 403);
    const page = await app.call('/staff-auth.html', { headers: { host: hostname } });
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'self' https:\/\/replit.com/);
    assert.equal(page.headers.get('x-frame-options'), null);
    const cases = await app.call('/api/cases', { headers: { host: hostname } });
    assert.equal(cases.status, 403);
    assert.equal(cases.json.error, 'agency_scope_required');
  } finally {
    await app.close();
  }
});

test('local mode keeps remote hosts and iframe embedding blocked', async () => {
  const app = await startTestServer({ signedIn: false });
  try {
    assert.equal(await callHost(app.port, 'example.replit.dev'), 403);
    const page = await app.call('/signin.html');
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  } finally {
    await app.close();
  }
});

test('Clerk protect probes on selected ports are allowed without widening other directives', () => {
  const previewPolicy = clerkContentSecurityPolicy(true);
  assert.match(previewPolicy, /connect-src[^;]*https:\/\/\*\.client\.protect\.clerk\.com:\*/);
  assert.match(previewPolicy, /script-src 'self'/);
  assert.match(previewPolicy, /frame-ancestors 'self' https:\/\/replit\.com/);
  assert.doesNotMatch(previewPolicy, /script-src[^;]*client\.protect\.clerk\.com/);
});
