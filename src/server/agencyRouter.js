import { createServer as createHttpServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createLogger } from '../observability/logger.js';

const SECURITY_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/;

export function normalizeHostHeader(header) {
  if (typeof header !== 'string' || header.length > 300 || header.trim() !== header) return null;
  try {
    const parsed = new URL(`http://${header}`);
    if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    return hostname === '[::1]' || HOSTNAME.test(hostname) ? hostname : null;
  } catch {
    return null;
  }
}

export function isLoopbackHostname(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
    || typeof hostname === 'string' && hostname.endsWith('.localhost') && HOSTNAME.test(hostname);
}

function sendJson(response, status, body, requestId) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    'x-request-id': requestId,
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

/**
 * Routes configured agency hosts to their dispatcher and unassigned localhost names to neutral entry.
 * Ordinary tenant selection never trusts a path, query, body, or forwarding header.
 * Platform-owner casework is checked separately inside the selected dispatcher.
 */
export function createAgencyRouter({
  tenants,
  aliases = {},
  healthCheck,
  neutralHostnames = [],
  entryServer = null,
  allowUnconfiguredHealthProbes = Boolean(process.env.K_SERVICE),
  logger = createLogger({ format: process.env.K_SERVICE ? 'json' : 'text' }),
}) {
  if (!Array.isArray(tenants)) throw new TypeError('Agency servers must be provided as a list.');
  const byAgencyId = new Map();
  const byHostname = new Map();
  for (const tenant of tenants) {
    if (!tenant || typeof tenant.agencyId !== 'string' || !tenant.server || !tenant.db
      || !Array.isArray(tenant.hostnames) || tenant.hostnames.length === 0) {
      throw new TypeError('Each agency server needs an ID, database, server, and exact hostnames.');
    }
    if (byAgencyId.has(tenant.agencyId)) throw new TypeError('Duplicate agency server ID.');
    byAgencyId.set(tenant.agencyId, tenant);
    for (const rawHostname of tenant.hostnames) {
      const hostname = normalizeHostHeader(rawHostname);
      if (!hostname || hostname !== rawHostname || byHostname.has(hostname)) throw new TypeError('Agency hostnames must be unique exact hostnames.');
      byHostname.set(hostname, tenant);
    }
  }
  for (const [rawHostname, agencyId] of Object.entries(aliases)) {
    const hostname = normalizeHostHeader(rawHostname);
    const tenant = byAgencyId.get(agencyId);
    if (!hostname || hostname !== rawHostname || !tenant || byHostname.has(hostname)) {
      throw new TypeError('Agency aliases must point to a configured agency without hostname conflicts.');
    }
    byHostname.set(hostname, tenant);
  }
  if (neutralHostnames.some((host) => normalizeHostHeader(host) !== host || byHostname.has(host))
    || ((neutralHostnames.length || tenants.length === 0) && !entryServer)
    || (tenants.length === 0 && neutralHostnames.length === 0)) {
    throw new TypeError('Neutral hosts must be exact, unassigned, and have an entry server.');
  }

  return createHttpServer((request, response) => {
    const hostname = normalizeHostHeader(request.headers.host);
    const tenant = hostname ? byHostname.get(hostname) : null;
    const neutral = neutralHostnames.includes(hostname) || isLoopbackHostname(hostname) && !tenant;
    const requestId = request.requestId ?? randomUUID();
    const isHealthProbe = (request.method === 'GET' || request.method === 'HEAD')
      && (request.url === '/healthz' || request.url === '/readyz');
    if (isHealthProbe && (tenant || neutral || allowUnconfiguredHealthProbes)) {
      request.requestId = requestId;
      const probe = request.url === '/readyz' ? 'readiness' : 'liveness';
      if (probe === 'liveness') {
        sendJson(response, 200, { status: 'ok', requestId }, requestId);
        return;
      }
      (async () => {
        let dependency = 'platform_database';
        try {
          if (tenant) {
            dependency = 'agency_database';
            tenant.db.prepare('SELECT 1 AS healthy').get();
          }
          dependency = 'platform_database';
          await healthCheck?.();
          sendJson(response, 200, { status: 'ready', requestId }, requestId);
        } catch (error) {
          logger.error('health.probe_failed', {
            requestId,
            probe,
            dependency,
            agencyId: tenant?.agencyId ?? 'platform',
            error,
          });
          sendJson(response, 503, { status: 'not_ready', requestId }, requestId);
        }
      })();
      return;
    }

    if (!tenant && !neutral) {
      sendJson(response, 421, {
        error: 'agency_host_not_configured',
        message: 'No agency site is mapped to this hostname.',
        nextStep: 'Return to the home page to choose an agency, or ask the platform owner to verify the agency hostname and configure ingress.',
        requestId,
      }, requestId);
      return;
    }

    request.requestId = requestId;
    (neutral ? entryServer : tenant.server).emit('request', request, response);
  });
}
