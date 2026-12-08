import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { clerkMiddleware, getAuth } from '@clerk/express';
import { publishableKeyFromHost } from '@clerk/shared/keys';
import { CLERK_PROXY_PATH, clerkProxyMiddleware, getClerkProxyHost } from './clerkProxyMiddleware.js';
import { isLoopbackHostname, normalizeHostHeader } from './agencyRouter.js';
import { clerkContentSecurityPolicy } from './clerkSecurity.js';

export function createClerkGateway({ router, tenants, neutralHostnames = [], publicDirectory, preview }) {
  if (!process.env.CLERK_SECRET_KEY || !process.env.CLERK_PUBLISHABLE_KEY) throw new Error('Clerk must be provisioned before starting the app.');
  const hosts = new Set([...tenants.flatMap((tenant) => tenant.hostnames), ...neutralHostnames]);
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const hostname = normalizeHostHeader(req.headers.host);
    if (!hosts.has(hostname) && !isLoopbackHostname(hostname)) {
      router.emit('request', req, res);
      return;
    }
    // Never use caller-supplied forwarding headers to choose an agency or auth host.
    req.headers['x-forwarded-host'] = req.headers.host;
    if (!['https', 'http'].includes(req.headers['x-forwarded-proto'])) delete req.headers['x-forwarded-proto'];
    next();
  });
  app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
  app.use(cors({ credentials: true, origin: false }));
  app.use(
    clerkMiddleware((req) => ({
      publishableKey: publishableKeyFromHost(
        getClerkProxyHost(req) ?? "",
        process.env.CLERK_PUBLISHABLE_KEY,
      ),
    })),
  );
  app.use((req, res, next) => {
    req.staffClerkId = getAuth(req)?.userId ?? null;
    const path = req.path;
    if (path === '/signin.html') {
      res.redirect(302, '/sign-in');
      return;
    }
    // Anonymous visitors get the public landing page from the application
    // router. Authentication must not replace the public front door.
    const authPage = (path === '/' && Boolean(req.staffClerkId)) || path === '/setup.html' || path === '/staff-access'
      || path === '/partner-access' || path === '/sign-out'
      || path === '/resident' || path === '/resident/' || path === '/resident/account' || path === '/vita-practice'
      || /^\/sign-(?:in|up)(?:\/|$)/.test(path);
    if (authPage && (req.method === 'GET' || req.method === 'HEAD')) {
      res.set({
        'cache-control': 'no-store',
        'content-security-policy': clerkContentSecurityPolicy(preview),
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      });
      res.sendFile(join(publicDirectory, 'staff-auth.html'));
      return;
    }
    next();
  });
  app.use((req, res) => router.emit('request', req, res));
  app.use((error, _req, res, _next) => {
    const requestId = randomUUID();
    console.error(JSON.stringify({ level: 'error', event: 'clerk.request.failed', requestId, errorName: error?.name ?? 'Error' }));
    if (!res.headersSent) res.status(503).json({ error: 'authentication_unavailable', message: 'Authentication is temporarily unavailable. Please try again.', requestId });
    else res.end();
  });
  return createServer(app);
}
