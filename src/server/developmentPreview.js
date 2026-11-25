import { createHash, randomBytes } from 'node:crypto';
import { AppError } from '../errors.js';
import { normalizeHostHeader } from './agencyRouter.js';

export const DEVELOPMENT_SCOPE_COOKIE = 'jawn_development_agency';
const LIFETIME_SECONDS = 60 * 60;
const hash = (value) => createHash('sha256').update(value).digest('hex');

// A development routing context only selects an agency runtime. It is not a
// staff, resident or partner grant; every API checks that role in the selected agency.
export function createDevelopmentPreviewStorage({ db, clock = () => new Date() }) {
  db.exec(`CREATE TABLE IF NOT EXISTS development_agency_context (
    token_hash TEXT PRIMARY KEY, agency_id TEXT NOT NULL, hostname TEXT NOT NULL,
    subject TEXT NOT NULL, expires_at TEXT NOT NULL
  )`);
  return {
    create(agencyId, hostname, subject) {
      db.prepare('DELETE FROM development_agency_context WHERE expires_at<=?').run(clock().toISOString());
      const token = randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO development_agency_context VALUES (?, ?, ?, ?, ?)')
        .run(hash(token), agencyId, hostname, subject,
          new Date(clock().getTime() + LIFETIME_SECONDS * 1000).toISOString());
      return token;
    },
    read(token, hostname, subject) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      return db.prepare(`SELECT agency_id FROM development_agency_context
        WHERE token_hash=? AND hostname=? AND subject=? AND expires_at>?`)
        .get(hash(token), hostname, subject, clock().toISOString())?.agency_id ?? null;
    },
  };
}

export function registerDevelopmentPreview({
  storage, preview, agencies, neutralHostnames, publicRoute, readJson, readCookie,
  sessionCookie, platformIdentity, platformOwner, platformCookie, sessionCookies,
}) {
  const enabled = Boolean(storage && preview && process.env.NODE_ENV !== 'production');
  const isShared = (request) => enabled
    && neutralHostnames.includes(normalizeHostHeader(request.headers.host));
  const assignments = (request) => request.staffClerkId && !platformIdentity(request)
    ? [...agencies.values()].filter((agency) => agency.staffAuth.userForClerkId(request.staffClerkId)
      || agency.partnerMemberships?.hasAnyMembership(request.staffClerkId))
    : [];
  const synthetic = (agency) => agency?.profile.environment === 'synthetic';
  if (enabled) {
    publicRoute('POST', '/api/development/agency', async (_match, request) => {
      if (!isShared(request)) throw new AppError(404, 'not_found', 'Not found.');
      const input = await readJson(request);
      if (Object.keys(input).join(',') !== 'agencyId' || typeof input.agencyId !== 'string') {
        throw new AppError(400, 'invalid_agency', 'Choose one configured development agency.');
      }
      const agency = agencies.get(input.agencyId);
      if (!synthetic(agency)) throw new AppError(400, 'invalid_agency', 'Choose one configured development agency.');
      const memberships = assignments(request);
      if (memberships.length > 1 || (memberships.length === 1 && memberships[0].agencyId !== agency.agencyId)) {
        throw new AppError(403, 'agency_access_required', 'Your staff account belongs to a different agency. Switch accounts to continue.');
      }
      const hostname = normalizeHostHeader(request.headers.host);
      if (platformIdentity(request)) {
        platformOwner.end(request.staffClerkId, readCookie(request, platformCookie), hostname, agencies);
      }
      const token = storage.create(agency.agencyId, hostname, request.staffClerkId ?? 'anonymous');
      return { status: 200, body: { agencyId: agency.agencyId, url: '/' }, headers: {
        'set-cookie': [
          sessionCookie(token, LIFETIME_SECONDS, DEVELOPMENT_SCOPE_COOKIE),
          ...sessionCookies.map((name) => sessionCookie('', 0, name)),
        ],
      } };
    });
  }
  return {
    isShared,
    isSelection(request, pathname) {
      return isShared(request) && pathname === '/api/development/agency';
    },
    runtimeFor(request) {
      if (!isShared(request)) return null;
      const memberships = assignments(request);
      if (memberships.length > 1) return null;
      if (memberships.length === 1) return synthetic(memberships[0]) ? memberships[0] : null;
      const agencyId = storage.read(readCookie(request, DEVELOPMENT_SCOPE_COOKIE),
        normalizeHostHeader(request.headers.host), request.staffClerkId ?? 'anonymous');
      const agency = agencies.get(agencyId);
      return synthetic(agency) ? agency : null;
    },
  };
}
