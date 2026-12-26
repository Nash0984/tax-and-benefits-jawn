import { isIP } from 'node:net';
import { AppError } from '../errors.js';
import { isLoopbackHostname, normalizeHostHeader } from './agencyRouter.js';

export const JSON_BODY_LIMIT = 64 * 1024;

export const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
});

export const SECURITY_HEADERS = Object.freeze({
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
});

export const SESSION_COOKIE = 'ivs_session';
export const PERSON_COOKIE = 'ivs_person';
export const APPLICANT_COOKIE = 'ivs_applicant';
export const PLATFORM_AGENCY_COOKIE = '__Host-ivs_platform_agency';
export const PUBLIC_APPLICATION_COOKIE = '__Host-ivs_public_application';
export const INTERVIEW_DRAFT_COOKIE = '__Host-ivs_interview_draft';

export function pageSecurityHeadersFor(preview) {
  const headers = { ...SECURITY_HEADERS };
  if (preview) {
    headers['content-security-policy'] = SECURITY_HEADERS['content-security-policy'].replace(
      "frame-ancestors 'none'",
      "frame-ancestors 'self' https://replit.com https://*.replit.dev",
    );
    delete headers['x-frame-options'];
  }
  return headers;
}

export function readCookie(request, name) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function readPlatformAgencyId(request) {
  const value = readCookie(request, PLATFORM_AGENCY_COOKIE);
  if (typeof value !== 'string') return null;
  try { return decodeURIComponent(value); } catch { return null; }
}

// HttpOnly keeps the token away from page scripts. SameSite=Strict stops other sites from making the browser send it.
export const sessionCookie = (token, maxAgeSeconds, name = SESSION_COOKIE) => `${name}=${token}; HttpOnly; SameSite=Strict; Secure; Path=/; Max-Age=${maxAgeSeconds}`;
export const platformAgencyCookie = (agencyId) => `${PLATFORM_AGENCY_COOKIE}=${encodeURIComponent(agencyId)}; HttpOnly; SameSite=Strict; Secure; Path=/`;
export const clearPlatformAgencyCookie = `${PLATFORM_AGENCY_COOKIE}=; HttpOnly; SameSite=Strict; Secure; Path=/; Max-Age=0`;

export function sendJson(response, status, body, extraHeaders = {}) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    ...extraHeaders,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

export function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let exceeded = false;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) exceeded = true; // keep reading so the sender gets an answer, but stop storing
      else chunks.push(chunk);
    });
    request.on('end', () => {
      if (exceeded) reject(new AppError(413, 'body_too_large', 'That request is too large.'));
      else resolve(Buffer.concat(chunks));
    });
    request.on('error', reject);
  });
}

export async function readJson(request) {
  const type = (request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new AppError(415, 'json_required', 'Send JSON with the content type application/json.');
  const raw = await readBody(request, JSON_BODY_LIMIT);
  if (raw.length === 0) return {};
  try {
    const value = JSON.parse(raw.toString('utf8'));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value;
  } catch {
    throw new AppError(400, 'invalid_json', 'The request body is not valid JSON.');
  }
}

export function checkRequestOrigin(request, allowedHostnames) {
  const host = request.headers.host ?? '';
  const hostname = normalizeHostHeader(host);
  if (!hostname || !isLoopbackHostname(hostname) && !allowedHostnames.has(hostname)) {
    throw new AppError(403, 'host_not_allowed', 'This host is not allowed.');
  }
  const origin = request.headers.origin;
  if (origin && request.method !== 'GET' && request.method !== 'HEAD') {
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new AppError(403, 'origin_not_allowed', 'The request came from another site.');
    }
    if (originHost !== host) throw new AppError(403, 'origin_not_allowed', 'The request came from another site.');
  }
}

// When behind a single trusted edge proxy (such as Cloud Run / Google Frontend), the proxy appends
// the real connecting client IP at the right end of X-Forwarded-For. Reading the rightmost valid IP
// prevents attackers from bypassing rate limits by prepending spoofed X-Forwarded-For values.
// When trustProxy is false, forwarded headers are ignored completely.
export function clientIpForRequest(request, trustProxy = false) {
  if (trustProxy) {
    const rawHeader = request.headers?.['x-forwarded-for'];
    const headerValue = Array.isArray(rawHeader) ? rawHeader.join(',') : rawHeader;
    if (typeof headerValue === 'string' && headerValue.trim()) {
      const candidates = headerValue.split(',');
      for (let i = candidates.length - 1; i >= 0; i -= 1) {
        const candidate = candidates[i].trim().replace(/^\[|\]$/g, '');
        if (candidate && isIP(candidate) !== 0) return candidate;
      }
    }
  }
  return request.socket?.remoteAddress ?? 'unknown';
}

export function isSecureRequest(request, trustProxy = false) {
  if (request.socket?.encrypted === true) return true;
  if (trustProxy === true) {
    const rawProto = request.headers?.['x-forwarded-proto'];
    const protoValue = Array.isArray(rawProto) ? rawProto[0] : rawProto;
    if (typeof protoValue === 'string') {
      const proto = protoValue.split(',')[0].trim().toLowerCase();
      return proto === 'https';
    }
  }
  return false;
}

export function requireHttpsForExternalHost(request, trustProxy = false) {
  const hostname = normalizeHostHeader(request.headers?.host);
  if (hostname && !isLoopbackHostname(hostname) && !isSecureRequest(request, trustProxy)) {
    throw new AppError(403, 'https_required', 'Send partner records over HTTPS.');
  }
}
