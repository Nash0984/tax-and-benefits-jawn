import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { join, resolve, relative } from 'node:path';
import { isLoopbackHostname, normalizeHostHeader } from './agencyRouter.js';
import { createLogger } from '../observability/logger.js';
import { authContentSecurityPolicy } from './authSecurity.js';
import { createOidcClient, parseCookies, sealCookieValue, unsealCookieValue } from './oidcTokenVerifier.js';
import { trimTrailingSlashes } from './trimTrailingSlashes.js';

const SESSION_COOKIE = 'jawn_oidc_session';
const TX_COOKIE = 'jawn_oidc_tx';
const TX_TTL_SECONDS = 600;
const SESSION_TTL_SECONDS = 8 * 60 * 60;

const ALLOWED_RETURN_PATHS = new Map([
  ['/', '/'],
  ['/platform-owner.html', '/platform-owner.html'],
  ['/caseworker.html', '/caseworker.html'],
  ['/staff-access', '/staff-access'],
  ['/staff-management.html', '/staff-management.html'],
  ['/ai-provider-settings.html', '/ai-provider-settings.html'],
  ['/partner.html', '/partner.html'],
  ['/partner-access', '/partner-access'],
  ['/resident', '/resident'],
  ['/resident/account', '/resident/account'],
  ['/vita-practice', '/vita-practice'],
  ['/programs/', '/programs/'],
  ['/rules.html', '/rules.html'],
  ['/jurisdiction-rules.html', '/jurisdiction-rules.html'],
  ['/program-cases.html', '/program-cases.html'],
  ['/program-policy.html', '/program-policy.html'],
  ['/review.html', '/review.html'],
  ['/eligibility-qc-corrections.html', '/eligibility-qc-corrections.html'],
  ['/application.html', '/application.html'],
  ['/apply.html', '/apply.html'],
  ['/consent.html', '/consent.html'],
]);

function safeReturnTo(value) {
  if (typeof value !== 'string') return '/';
  return ALLOWED_RETURN_PATHS.get(value.trim()) ?? '/';
}

function requestOrigin(req, configuredBaseUrl) {
  if (configuredBaseUrl) return trimTrailingSlashes(configuredBaseUrl);
  const host = req.headers.host || 'localhost';
  const hostname = normalizeHostHeader(host);
  const proto = isLoopbackHostname(hostname) ? 'http' : 'https';
  return `${proto}://${host}`;
}

function cookieHeader(name, value, { maxAge, secure }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function createOidcGateway({
  router,
  tenants = [],
  neutralHostnames = [],
  publicDirectory,
  preview = false,
  oidcConfig = {},
  logger = createLogger({ format: process.env.K_SERVICE ? 'json' : 'text' }),
}) {
  const issuerUrl = oidcConfig.issuerUrl ?? process.env.OIDC_ISSUER_URL;
  const clientId = oidcConfig.clientId ?? process.env.OIDC_CLIENT_ID;
  const clientSecret = oidcConfig.clientSecret ?? process.env.OIDC_CLIENT_SECRET ?? '';
  const audience = oidcConfig.audience ?? process.env.OIDC_AUDIENCE ?? '';
  const enforcedMfaAal = oidcConfig.enforcedMfaAal ?? process.env.OIDC_ENFORCED_WORKSPACE_MFA_AAL ?? '';
  const scopes = oidcConfig.scopes ?? process.env.OIDC_SCOPES ?? 'openid email profile';
  const appBaseUrl = oidcConfig.appBaseUrl ?? process.env.APP_BASE_URL ?? '';
  const sessionSecret = oidcConfig.sessionSecret
    ?? process.env.OIDC_SESSION_SECRET
    ?? process.env.SESSION_SECRET
    ?? randomBytes(32).toString('hex');

  const oidc = issuerUrl && clientId
    ? createOidcClient({
      issuerUrl,
      clientId,
      clientSecret,
      audience,
      enforcedMfaAal,
      fetchImpl: oidcConfig.fetchImpl,
    })
    : null;

  const hosts = new Set([...tenants.flatMap((tenant) => tenant.hostnames), ...neutralHostnames]);
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use((req, res, next) => {
    req.requestId = req.requestId ?? randomUUID();
    res.setHeader('x-request-id', req.requestId);
    next();
  });

  app.use((req, res, next) => {
    const hostname = normalizeHostHeader(req.headers.host);
    if (!hosts.has(hostname) && !isLoopbackHostname(hostname)) {
      router.emit('request', req, res);
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const session = unsealCookieValue(cookies[SESSION_COOKIE], sessionSecret);
    req.oidcIdentity = session ? {
      sub: session.sub,
      email: session.email ?? null,
      emailVerified: session.emailVerified === true,
      name: session.name ?? null,
    } : null;
    req.staffClerkId = req.oidcIdentity?.sub ?? null;
    next();
  });

  app.use(cors({ credentials: true, origin: false }));

  app.get('/api/auth/oidc/session', (req, res) => {
    res.set('cache-control', 'no-store');
    res.json({
      provider: 'oidc',
      signedIn: Boolean(req.oidcIdentity),
      userId: req.oidcIdentity?.sub ?? null,
      email: req.oidcIdentity?.email ?? null,
      emailVerified: req.oidcIdentity?.emailVerified === true,
      name: req.oidcIdentity?.name ?? null,
    });
  });

  async function startLogin(req, res, next) {
    if (!oidc) {
      res.status(503).json({
        error: 'oidc_not_configured',
        message: 'OpenID Connect sign-in is not configured in this environment. Set OIDC_ISSUER_URL and OIDC_CLIENT_ID.',
      });
      return;
    }
    try {
      const doc = await oidc.discover();
      const state = randomBytes(24).toString('base64url');
      const nonce = randomBytes(24).toString('base64url');
      const codeVerifier = randomBytes(32).toString('base64url');
      const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
      const returnTo = safeReturnTo(req.query.returnTo || req.query.next || '/');
      const origin = requestOrigin(req, appBaseUrl);
      const redirectUri = `${origin}/auth/oidc/callback`;
      const secure = origin.startsWith('https://');

      const txCookie = sealCookieValue({
        state,
        nonce,
        codeVerifier,
        returnTo,
        redirectUri,
        exp: Math.floor(Date.now() / 1000) + TX_TTL_SECONDS,
      }, sessionSecret);
      res.append('set-cookie', cookieHeader(TX_COOKIE, txCookie, { maxAge: TX_TTL_SECONDS, secure }));

      const authUrl = new URL(doc.authorization_endpoint);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('client_id', clientId);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('scope', scopes);
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('nonce', nonce);
      authUrl.searchParams.set('code_challenge', codeChallenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');
      if (enforcedMfaAal) authUrl.searchParams.set('acr_values', enforcedMfaAal);
      res.redirect(302, authUrl.href);
    } catch (error) {
      next(error);
    }
  }

  app.get('/auth/oidc/login', startLogin);

  app.get('/auth/oidc/callback', async (req, res) => {
    if (!oidc) {
      res.status(503).json({
        error: 'oidc_not_configured',
        message: 'OpenID Connect sign-in is not configured in this environment.',
      });
      return;
    }
    const origin = requestOrigin(req, appBaseUrl);
    const secure = origin.startsWith('https://');
    res.append('set-cookie', cookieHeader(TX_COOKIE, '', { maxAge: 0, secure }));
    if (req.query.error) {
      res.status(401).json({ error: 'oidc_sign_in_failed', message: 'Sign-in was canceled or rejected by your identity provider.' });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const tx = unsealCookieValue(cookies[TX_COOKIE], sessionSecret);
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!tx || !code || !state || state !== tx.state) {
      res.status(400).json({ error: 'invalid_oidc_state', message: 'Sign-in session expired or did not match. Try signing in again.' });
      return;
    }
    try {
      const tokenResponse = await oidc.exchangeCode({
        code,
        codeVerifier: tx.codeVerifier,
        redirectUri: tx.redirectUri,
      });
      const identity = await oidc.verifyIdToken(tokenResponse.id_token, { expectedNonce: tx.nonce });
      const exp = Math.min(identity.exp, Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS);
      const sessionCookie = sealCookieValue({ ...identity, exp }, sessionSecret);
      res.append('set-cookie', cookieHeader(SESSION_COOKIE, sessionCookie, { maxAge: SESSION_TTL_SECONDS, secure }));
      res.redirect(302, safeReturnTo(tx.returnTo));
    } catch (error) {
      const requestId = req.requestId;
      logger.error('oidc.callback_failed', { requestId, error });
      res.status(401).json({
        error: 'oidc_verification_failed',
        message: 'Could not verify your identity token. Please sign in again.',
        requestId,
      });
    }
  });

  async function handleLogout(req, res) {
    const origin = requestOrigin(req, appBaseUrl);
    const secure = origin.startsWith('https://');
    res.append('set-cookie', cookieHeader(SESSION_COOKIE, '', { maxAge: 0, secure }));
    res.append('set-cookie', cookieHeader(TX_COOKIE, '', { maxAge: 0, secure }));
    if (req.method === 'POST') {
      res.json({ signedOut: true });
      return;
    }
    res.redirect(302, '/');
  }

  app.post('/auth/oidc/logout', handleLogout);
  app.get('/sign-out', handleLogout);

  const resolvedPublicDirectory = resolve(publicDirectory);
  const resolvedAuthFile = resolve(resolvedPublicDirectory, 'staff-auth.html');
  const relativePath = relative(resolvedPublicDirectory, resolvedAuthFile);
  if (relativePath.startsWith('..') || resolve(relativePath) === relativePath) {
    throw new Error('Invalid file path configuration');
  }

  app.use((req, res, next) => {
    const path = req.path;
    if (path === '/signin.html') {
      res.redirect(302, '/auth/oidc/login');
      return;
    }
    const authPage = (path === '/' && Boolean(req.staffClerkId)) || path === '/setup.html' || path === '/staff-access'
      || path === '/partner-access'
      || path === '/resident' || path === '/resident/' || path === '/resident/account' || path === '/vita-practice'
      || /^\/sign-(?:in|up)(?:\/|$)/.test(path);
    if (authPage && (req.method === 'GET' || req.method === 'HEAD')) {
      res.set({
        'cache-control': 'no-store',
        'content-security-policy': authContentSecurityPolicy(preview),
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      });
      res.sendFile(resolvedAuthFile);
      return;
    }
    next();
  });

  app.use((req, res) => router.emit('request', req, res));
  app.use((error, req, res, _next) => {
    const requestId = req.requestId ?? randomUUID();
    logger.error('oidc.request_failed', { requestId, error });
    if (!res.headersSent) {
      res.status(503).json({
        error: 'authentication_unavailable',
        message: 'Authentication is temporarily unavailable. Please try again.',
        requestId,
      });
    } else {
      res.end();
    }
  });

  return createServer(app);
}
