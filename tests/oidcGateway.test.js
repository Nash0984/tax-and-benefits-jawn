import assert from 'node:assert/strict';
import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { createOidcGateway } from '../src/server/oidcGateway.js';
import { createLogger } from '../src/observability/logger.js';

function signJwt(payload, privateKey, kid) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${body}`);
  const sig = signer.sign(privateKey).toString('base64url');
  return `${header}.${body}.${sig}`;
}

async function startMockOidcProvider({ issuerMode = 'normal' } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key-1', use: 'sig', alg: 'RS256' };
  const issuedCodes = new Map();
  let nextClaimsOverride = {};

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${server.address().port}`);
    const origin = `http://127.0.0.1:${server.address().port}`;
    if (url.pathname === '/.well-known/openid-configuration') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        jwks_uri: `${origin}/jwks`,
      }));
      return;
    }
    if (url.pathname === '/jwks') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      const entry = issuedCodes.get(form.get('code'));
      if (!entry) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      const computedChallenge = createHash('sha256').update(form.get('code_verifier') || '').digest('base64url');
      if (computedChallenge !== entry.codeChallenge) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      let idToken = signJwt({
        iss: origin,
        sub: 'oidc-user-42',
        aud: 'jawn-client',
        email: 'director@agency.gov',
        email_verified: true,
        name: 'Agency Director',
        nonce: entry.nonce,
        iat: now,
        exp: now + 3600,
        ...nextClaimsOverride,
      }, privateKey, jwk.kid);
      if (issuerMode === 'tamper') idToken = `${idToken.slice(0, -4)}AAAA`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'mock-access', token_type: 'Bearer', id_token: idToken }));
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    registerCode(code, { nonce, codeChallenge }) { issuedCodes.set(code, { nonce, codeChallenge }); },
    setClaimsOverride(claims) { nextClaimsOverride = claims; },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function mergeCookies(existing, setCookieHeaders) {
  const jar = new Map(existing);
  for (const raw of setCookieHeaders || []) {
    const [pair, ...attrs] = raw.split(';');
    const idx = pair.indexOf('=');
    const name = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    const expired = attrs.some((a) => /max-age=0/i.test(a.trim()));
    if (expired || !val) jar.delete(name);
    else jar.set(name, val);
  }
  return jar;
}

function cookieHeaderFromJar(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

test('standard OIDC gateway completes PKCE login, enforces MFA, blocks open redirects, and signs out', async (t) => {
  const idp = await startMockOidcProvider();
  t.after(() => idp.close());
  const lines = [];
  const logger = createLogger({
    format: 'json',
    stdout: { write: (line) => lines.push(line) },
    stderr: { write: (line) => lines.push(line) },
  });

  const downstream = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      staffClerkId: req.staffClerkId ?? null,
      oidcEmail: req.oidcIdentity?.email ?? null,
    }));
  });

  const gateway = createOidcGateway({
    router: downstream,
    publicDirectory: join(process.cwd(), 'public'),
    oidcConfig: {
      issuerUrl: idp.origin,
      clientId: 'jawn-client',
      clientSecret: 'test-client-secret',
      enforcedMfaAal: 'aal2',
      sessionSecret: 'test-session-signing-secret-32-bytes!',
    },
    logger,
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => gateway.close(resolve)));
  const base = `http://127.0.0.1:${gateway.address().port}`;

  // 1. Start login with an attempted open redirect (//evil.example) — must sanitize to /
  const loginRes = await fetch(`${base}/auth/oidc/login?returnTo=//evil.example`, { redirect: 'manual' });
  assert.equal(loginRes.status, 302);
  const authUrl = new URL(loginRes.headers.get('location'));
  assert.equal(authUrl.origin, idp.origin);
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.get('acr_values'), 'aal2');
  let jar = mergeCookies(new Map(), loginRes.headers.getSetCookie());

  // 2. Wrong state is rejected
  const badState = await fetch(`${base}/auth/oidc/callback?code=c1&state=wrong`, {
    headers: { cookie: cookieHeaderFromJar(jar) },
    redirect: 'manual',
  });
  assert.equal(badState.status, 400);

  // 3. Token without MFA claim is rejected when OIDC_ENFORCED_WORKSPACE_MFA_AAL=aal2
  const login2 = await fetch(`${base}/auth/oidc/login?returnTo=/platform-owner.html`, { redirect: 'manual' });
  const authUrl2 = new URL(login2.headers.get('location'));
  jar = mergeCookies(new Map(), login2.headers.getSetCookie());
  idp.registerCode('code-no-mfa', {
    nonce: authUrl2.searchParams.get('nonce'),
    codeChallenge: authUrl2.searchParams.get('code_challenge'),
  });
  idp.setClaimsOverride({});
  const noMfaRes = await fetch(
    `${base}/auth/oidc/callback?code=code-no-mfa&state=${encodeURIComponent(authUrl2.searchParams.get('state'))}`,
    { headers: { cookie: cookieHeaderFromJar(jar) }, redirect: 'manual' },
  );
  assert.equal(noMfaRes.status, 401);
  const callbackFailure = lines.map((line) => JSON.parse(line))
    .find((event) => event.event === 'oidc.callback_failed');
  assert.ok(callbackFailure);
  assert.equal(callbackFailure.requestId, noMfaRes.headers.get('x-request-id'));
  assert.equal(lines.join('').includes('director@agency.gov'), false);

  // 4. Token with valid RS256 signature + AAL2 MFA completes login and hydrates req.staffClerkId
  const login3 = await fetch(`${base}/auth/oidc/login?returnTo=/platform-owner.html`, { redirect: 'manual' });
  const authUrl3 = new URL(login3.headers.get('location'));
  jar = mergeCookies(new Map(), login3.headers.getSetCookie());
  idp.registerCode('code-mfa-ok', {
    nonce: authUrl3.searchParams.get('nonce'),
    codeChallenge: authUrl3.searchParams.get('code_challenge'),
  });
  idp.setClaimsOverride({ acr: 'urn:nist:800-63-3:aal2', amr: ['pwd', 'mfa'] });
  const cbRes = await fetch(
    `${base}/auth/oidc/callback?code=code-mfa-ok&state=${encodeURIComponent(authUrl3.searchParams.get('state'))}`,
    { headers: { cookie: cookieHeaderFromJar(jar) }, redirect: 'manual' },
  );
  assert.equal(cbRes.status, 302);
  assert.equal(cbRes.headers.get('location'), '/platform-owner.html');
  jar = mergeCookies(jar, cbRes.headers.getSetCookie());

  const sessionRes = await fetch(`${base}/api/auth/oidc/session`, { headers: { cookie: cookieHeaderFromJar(jar) } });
  assert.equal(sessionRes.status, 200);
  const sessionBody = await sessionRes.json();
  assert.equal(sessionBody.signedIn, true);
  assert.equal(sessionBody.userId, 'oidc-user-42');
  assert.equal(sessionBody.email, 'director@agency.gov');

  const downstreamRes = await fetch(`${base}/api/protected-check`, { headers: { cookie: cookieHeaderFromJar(jar) } });
  assert.deepEqual(await downstreamRes.json(), {
    staffClerkId: 'oidc-user-42',
    oidcEmail: 'director@agency.gov',
  });

  // 5. Logout clears session cookie
  const logoutRes = await fetch(`${base}/auth/oidc/logout`, {
    method: 'POST',
    headers: { cookie: cookieHeaderFromJar(jar) },
  });
  assert.equal(logoutRes.status, 200);
  jar = mergeCookies(jar, logoutRes.headers.getSetCookie());
  const afterLogout = await fetch(`${base}/api/auth/oidc/session`, { headers: { cookie: cookieHeaderFromJar(jar) } });
  assert.equal((await afterLogout.json()).signedIn, false);
});

test('OIDC gateway rejects tampered ID token signatures', async (t) => {
  const idp = await startMockOidcProvider({ issuerMode: 'tamper' });
  t.after(() => idp.close());

  const gateway = createOidcGateway({
    router: createServer((_req, res) => res.writeHead(200).end()),
    publicDirectory: join(process.cwd(), 'public'),
    oidcConfig: {
      issuerUrl: idp.origin,
      clientId: 'jawn-client',
      sessionSecret: 'test-session-signing-secret-32-bytes!',
    },
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => gateway.close(resolve)));
  const base = `http://127.0.0.1:${gateway.address().port}`;

  const loginRes = await fetch(`${base}/auth/oidc/login`, { redirect: 'manual' });
  const authUrl = new URL(loginRes.headers.get('location'));
  const jar = mergeCookies(new Map(), loginRes.headers.getSetCookie());
  idp.registerCode('tampered', {
    nonce: authUrl.searchParams.get('nonce'),
    codeChallenge: authUrl.searchParams.get('code_challenge'),
  });
  const cbRes = await fetch(
    `${base}/auth/oidc/callback?code=tampered&state=${encodeURIComponent(authUrl.searchParams.get('state'))}`,
    { headers: { cookie: cookieHeaderFromJar(jar) }, redirect: 'manual' },
  );
  assert.equal(cbRes.status, 401);
});
