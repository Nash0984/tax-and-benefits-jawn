import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { AppError } from '../errors.js';
import { hasAgencyPack } from '../interviews/agencyPackLoader.js';
import { normalizeHostHeader } from './agencyRouter.js';
import { authContentSecurityPolicy } from './authSecurity.js';
import {
  CONTENT_TYPES,
  readCookie,
  readPlatformAgencyId,
  SECURITY_HEADERS,
  SESSION_COOKIE,
} from './httpHelpers.js';

const NEUTRAL_HTML_PAGES = [
  '/home.html',
  '/staff-auth.html',
  '/platform-owner.html',
  '/platform-reference-publication.html',
  '/programs/index.html',
  '/rule-evidence-guide.html',
];

export function createStaticHandler({
  publicDirectory,
  agencies,
  agencyByHostname,
  platformOwner,
  platformIdentity,
  isNeutralHost,
  staffAuthMode,
  preview,
  pageSecurityHeaders,
}) {
  async function serveStatic(request, response, pathname) {
    const hostname = normalizeHostHeader(request.headers.host);
    const owner = await platformIdentity(request);
    const ownerSelectedAgency = owner ? agencies.get(readPlatformAgencyId(request)) : null;
    const staticRuntime = ownerSelectedAgency ?? (hostname ? agencyByHostname.get(hostname) : null);
    const staffMembership = staticRuntime && (staffAuthMode === 'clerk'
      ? staticRuntime.staffAuth.userForClerkId(request.staffClerkId)
      : staticRuntime.staffAuth.userForToken(readCookie(request, SESSION_COOKIE)));
    const authenticatedStaff = Boolean(request.staffClerkId || staffMembership || owner);
    const agencyServicePath = /^\/agency-services\/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\/?$/.exec(pathname);
    const agencyInterviewPath = /^\/agency-services\/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\/interviews\/([A-Za-z0-9][A-Za-z0-9._-]{0,79})\/?$/.exec(pathname);
    const unifiedInterviewPath = /^\/interviews\/([A-Za-z0-9][A-Za-z0-9_-]{0,31})\/?$/.exec(pathname);
    const programInterviewPath = /^\/interviews\/([A-Za-z0-9][A-Za-z0-9_-]{0,31})\/([A-Za-z0-9][A-Za-z0-9._-]{0,79})\/?$/.exec(pathname);

    if (agencyServicePath && !(await platformOwner?.agencyRegistry?.publicService(agencyServicePath[1]))) {
      throw new AppError(404, 'agency_service_unavailable', 'That agency service is not available.');
    }
    if (agencyInterviewPath) {
      const confirmed = await platformOwner?.agencyRegistry?.confirmProgramAuthority(agencyInterviewPath[1], agencyInterviewPath[2]);
      if (!confirmed || !hasAgencyPack(confirmed.program.jurisdictionCode)) {
        throw new AppError(404, 'agency_program_authority_required', 'That agency service does not have active confirmed authority for this program workflow.');
      }
    }
    if (unifiedInterviewPath && !hasAgencyPack(unifiedInterviewPath[1])) {
      throw new AppError(404, 'jurisdiction_interview_unavailable', 'No agency pack is configured for the requested jurisdiction.');
    }
    if (programInterviewPath) {
      const slug = programInterviewPath[1].toLowerCase();
      const activePrograms = hasAgencyPack(slug)
        ? ((await platformOwner?.agencyRegistry?.activeProgramsForJurisdiction(slug))?.active ?? [])
        : [];
      if (!activePrograms.some((program) => program.programCode === programInterviewPath[2].toLowerCase())) {
        throw new AppError(404, 'program_interview_unavailable', 'That program interview is not available under active confirmed agency authority.');
      }
    }

    const requested = agencyInterviewPath || unifiedInterviewPath || programInterviewPath ? '/interview.html'
      : agencyServicePath ? '/agency-service.html'
      : pathname === '/' && !authenticatedStaff ? '/home.html'
      : pathname === '/' && owner ? (staticRuntime ? '/caseworker.html' : '/platform-owner.html')
      : pathname === '/' ? (staffAuthMode === 'clerk' ? '/staff-auth.html' : '/caseworker.html')
      : pathname === '/staff-auth.html' || pathname.startsWith('/staff-auth.html/') ? '/staff-auth.html'
      : pathname === '/programs' || pathname === '/programs/' ? '/programs/index.html'
      : pathname;

    const decoded = decodeURIComponent(requested);
    const relative = normalize(decoded).replace(/^[/\\]+/, '');
    const filePath = join(publicDirectory, relative);
    const insidePublic = filePath === publicDirectory || filePath.startsWith(publicDirectory + sep);
    const hidden = relative.split(sep).some((part) => part.startsWith('.'));
    if (!insidePublic || hidden) throw new AppError(404, 'not_found', 'Not found.');
    const info = await stat(filePath).catch(() => null);
    if (!info || !info.isFile()) throw new AppError(404, 'not_found', 'Not found.');
    const type = relative === 'rule-evidence-demo.json' ? 'application/json; charset=utf-8' : CONTENT_TYPES[extname(filePath)];
    if (!type) throw new AppError(404, 'not_found', 'Not found.');
    const content = await readFile(filePath);
    response.writeHead(200, {
      ...pageSecurityHeaders,
      ...(staffAuthMode === 'clerk' ? { 'content-security-policy': authContentSecurityPolicy(preview) } : {}),
      'content-type': type,
      'cache-control': 'no-store',
      'content-length': content.length,
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  }

  return async function handleStaticRequest(request, response, pathname, search) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw new AppError(405, 'method_not_allowed', 'That method is not allowed.');
    }
    const owner = await platformIdentity(request);
    const hostname = normalizeHostHeader(request.headers.host);
    const ownerSelectedAgency = owner ? agencies.get(readPlatformAgencyId(request)) : null;
    const ownerPageAccess = Boolean(owner && (ownerSelectedAgency || (hostname && agencyByHostname.has(hostname))));
    const ownerNeedsAgency = owner && !ownerPageAccess && pathname.endsWith('.html')
      && !NEUTRAL_HTML_PAGES.includes(pathname);
    if (ownerNeedsAgency) {
      response.writeHead(303, { ...SECURITY_HEADERS, location: '/platform-owner.html#agencies', 'cache-control': 'no-store' });
      response.end();
      return;
    }
    if (isNeutralHost(hostname)
      && pathname.endsWith('.html') && !NEUTRAL_HTML_PAGES.includes(pathname)
      && !ownerPageAccess) {
      const query = new URLSearchParams({ entry: 'choose-agency' });
      const safeResumePath = pathname === '/apply.html' ? '/apply.html'
        : pathname === '/application.html' ? '/application.html'
        : pathname === '/partner.html' ? '/partner.html'
        : pathname === '/signin.html' ? '/signin.html'
        : pathname === '/program-cases.html' && new URLSearchParams(search).get('applicant') === '1'
          ? '/program-cases.html?applicant=1' : null;
      if (safeResumePath) query.set('next', safeResumePath);
      response.writeHead(303, { ...SECURITY_HEADERS, location: `/?${query}`, 'cache-control': 'no-store' });
      response.end();
      return;
    }
    await serveStatic(request, response, pathname);
  };
}
