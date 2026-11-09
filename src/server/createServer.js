import { createServer as createHttpServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { verifyAuditLog } from '../audit/auditLog.js';
import { createApplicationService } from '../applications/applicationService.js';
import { createCaseService } from '../cases/caseService.js';
import { MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { AppError } from '../errors.js';
import { createPartnerService } from '../partners/partnerService.js';
import { callTool, toolList } from '../mcp/tools.js';

const JSON_BODY_LIMIT = 64 * 1024;
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

function sendJson(response, status, body) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

function readBody(request, limit) {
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

async function readJson(request) {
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

function checkRequestOrigin(request) {
  const host = request.headers.host ?? '';
  const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  if (!LOCAL_HOSTNAMES.has(hostname)) throw new AppError(403, 'host_not_allowed', 'This tool only answers on this computer.');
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

function safeFileName(name) {
  return name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120);
}

export function createServer({ db, ruleSets, abawdRules, partnerApiSpec, options, employerRecords, documentStore, publicDirectory, clock = () => new Date() }) {
  const cases = createCaseService({ db, ruleSets, clock });
  const partners = abawdRules ? createPartnerService({ db, rules: abawdRules, clock }) : null;
  const applications = createApplicationService({ db, employerRecords, documentStore, clock });
  const caseworker = options.caseworkerName;

  const routes = [];
  const route = (method, pattern, handler) => routes.push({ method, pattern: new RegExp(`^${pattern}$`), handler });
  const idOf = (match) => Number(match[1]);

  route('GET', '/api/session', async () => ({ status: 200, body: { agencyName: options.agencyName, caseworkerName: caseworker, helpPhone: options.helpPhone ?? '' } }));
  route('GET', '/api/cases', async () => ({ status: 200, body: { cases: cases.listCases() } }));
  route('GET', '/api/cases/([0-9]+)', async (match) => ({ status: 200, body: cases.getCase(idOf(match)) }));
  route('PATCH', '/api/cases/([0-9]+)/household', async (match, request) => ({
    status: 200,
    body: cases.updateHousehold(idOf(match), await readJson(request), caseworker),
  }));
  route('POST', '/api/cases/([0-9]+)/income/confirm', async (match, request) => ({
    status: 200,
    body: cases.confirmIncome(idOf(match), await readJson(request), caseworker),
  }));
  route('POST', '/api/cases/([0-9]+)/decision', async (match, request) => {
    const body = await readJson(request);
    const result = cases.decide(idOf(match), { ...body, idempotencyKey: request.headers['idempotency-key'] }, caseworker);
    return { status: result.replayed ? 200 : 201, body: result.case };
  });
  route('POST', '/api/cases/([0-9]+)/escalate', async (match, request) => ({
    status: 200,
    body: cases.escalate(idOf(match), await readJson(request), caseworker),
  }));
  route('POST', '/api/cases/([0-9]+)/release', async (match) => ({
    status: 200,
    body: cases.releaseEscalation(idOf(match), caseworker),
  }));
  route('POST', '/api/cases/([0-9]+)/reopen', async (match, request) => ({
    status: 200,
    body: cases.reopen(idOf(match), await readJson(request), caseworker),
  }));
  route('GET', '/api/audit/verify', async () => ({ status: 200, body: verifyAuditLog(db) }));

  route('GET', '/api/documents/([0-9]+)', async (match) => {
    const row = db.prepare('SELECT original_name, content_type, stored_name FROM documents WHERE id = ?').get(Number(match[1]));
    if (!row) throw new AppError(404, 'document_not_found', 'That document does not exist.');
    return {
      status: 200,
      raw: documentStore.read(row.stored_name),
      headers: {
        'content-type': row.content_type,
        'content-disposition': `inline; filename="${safeFileName(row.original_name)}"`,
        'content-security-policy': 'sandbox',
        'cache-control': 'no-store',
      },
    };
  });

  if (abawdRules) {
    // The same cited-rules tools the MCP server offers, over HTTP for the rules page. Read-only; nothing is stored.
    const rulesContext = { clock, snapRuleSets: ruleSets, abawdRules };
    route('GET', '/api/rules/tools', async () => ({ status: 200, body: { tools: toolList() } }));
    route('POST', '/api/rules/tools/([a-z_]+)', async (match, request) => {
      const outcome = callTool(match[1], await readJson(request), rulesContext);
      if (!outcome) throw new AppError(404, 'unknown_tool', 'No rules tool has that name.');
      if (outcome.isError) return { status: 422, body: { error: 'rules_refused', message: outcome.text } };
      return { status: 200, body: { text: outcome.text, ...outcome.structured } };
    });
  }

  if (partners) {
    // Partner API for ABAWD hours and exemption records. Partners sign each record with their own key.
    // The admin and consent routes stand in for state staff screens and a person's consent screen.
    route('GET', '/api/partner/rules', async () => ({
      status: 200,
      body: {
        ruleSetId: abawdRules.id,
        monthlyHoursRequired: abawdRules.monthlyHoursRequired,
        activities: abawdRules.hourActivities.map((a) => ({ code: a.code, label: a.label, partnerTypes: a.partnerTypes, citation: a.citation })),
        maximumHoursInOneRecord: abawdRules.maximumHoursInOneRecord,
        exemptions: abawdRules.exemptions.map((e) => ({ code: e.code, label: e.label, partnerTypes: e.partnerTypes, citation: e.citation })),
        removedExemptions: abawdRules.removedExemptions.map((e) => ({ code: e.code, label: e.label, removedBy: e.removedBy })),
      },
    }));
    route('GET', '/api/partner/spec', async () => ({ status: 200, body: partnerApiSpec ?? {} }));
    route('POST', '/api/partner/records', async (_match, request) => ({ status: 201, body: partners.submitRecord(await readJson(request)) }));
    route('POST', '/api/admin/partners', async (_match, request) => ({ status: 201, body: partners.registerPartner(await readJson(request), caseworker) }));
    route('POST', '/api/admin/partners/([A-Za-z0-9-]+)/status', async (match, request) => ({
      status: 200,
      body: partners.setPartnerStatus(match[1], (await readJson(request)).status, caseworker),
    }));
    route('GET', '/api/admin/partner-records', async (_match, request) => {
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.listRecords(query.get('status') ?? 'pending') };
    });
    route('POST', '/api/admin/partner-records/([A-Za-z0-9-]+)/([A-Za-z0-9-]+)/review', async (match, request) => ({
      status: 200,
      body: partners.reviewRecord(match[1], match[2], await readJson(request), caseworker),
    }));
    route('GET', '/api/admin/people/([A-Za-z0-9-]+)/ledger', async (match) => ({ status: 200, body: partners.personLedger(match[1]) }));
    route('POST', '/api/consents', async (_match, request) => ({ status: 201, body: partners.grantConsent(await readJson(request), 'person') }));
    route('POST', '/api/consents/revoke', async (_match, request) => ({ status: 200, body: partners.revokeConsent(await readJson(request), 'person') }));
    route('GET', '/api/abawd/people/([A-Za-z0-9-]+)/months', async (match, request) => {
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.monthlyStatus(match[1], query.get('from'), query.get('to')) };
    });
  }

  route('GET', '/api/applications/([0-9]+)', async (match) => ({ status: 200, body: applications.getApplication(match[1]) }));
  route('GET', '/api/applications/([0-9]+)/documents', async (match) => ({ status: 200, body: { documents: applications.listDocuments(match[1]) } }));
  route('POST', '/api/applications/([0-9]+)/income-lookup', async (match) => ({
    status: 200,
    body: applications.lookupEmployerRecord(match[1]),
  }));
  route('POST', '/api/applications/([0-9]+)/documents', async (match, request) => {
    const buffer = await readBody(request, MAXIMUM_DOCUMENT_BYTES + 1024);
    let name = 'pay-stub';
    try {
      name = decodeURIComponent(request.headers['x-file-name'] ?? name);
    } catch {
      name = 'pay-stub';
    }
    return { status: 201, body: applications.saveDocument(match[1], buffer, name) };
  });
  route('POST', '/api/applications/([0-9]+)/income', async (match, request) => ({
    status: 201,
    body: applications.submitIncome(match[1], await readJson(request)),
  }));

  async function serveStatic(request, response, pathname) {
    const requested = pathname === '/' ? '/caseworker.html' : pathname;
    const decoded = decodeURIComponent(requested);
    const relative = normalize(decoded).replace(/^[/\\]+/, '');
    const filePath = join(publicDirectory, relative);
    const insidePublic = filePath === publicDirectory || filePath.startsWith(publicDirectory + sep);
    const hidden = relative.split(sep).some((part) => part.startsWith('.'));
    if (!insidePublic || hidden) throw new AppError(404, 'not_found', 'Not found.');
    const info = await stat(filePath).catch(() => null);
    if (!info || !info.isFile()) throw new AppError(404, 'not_found', 'Not found.');
    const type = CONTENT_TYPES[extname(filePath)];
    if (!type) throw new AppError(404, 'not_found', 'Not found.');
    const content = await readFile(filePath);
    response.writeHead(200, { ...SECURITY_HEADERS, 'content-type': type, 'cache-control': 'no-store', 'content-length': content.length });
    response.end(request.method === 'HEAD' ? undefined : content);
  }

  const server = createHttpServer(async (request, response) => {
    try {
      checkRequestOrigin(request);
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      if (pathname.startsWith('/api/')) {
        for (const candidate of routes) {
          if (candidate.method !== request.method) continue;
          const match = candidate.pattern.exec(pathname);
          if (!match) continue;
          const result = await candidate.handler(match, request);
          if (result.raw) {
            response.writeHead(result.status, { ...SECURITY_HEADERS, ...result.headers, 'content-length': result.raw.length });
            response.end(result.raw);
          } else {
            sendJson(response, result.status, result.body);
          }
          return;
        }
        throw new AppError(404, 'not_found', 'There is no such page in this tool.');
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') throw new AppError(405, 'method_not_allowed', 'That method is not allowed.');
      await serveStatic(request, response, pathname);
    } catch (error) {
      if (error instanceof AppError) {
        sendJson(response, error.status, { error: error.code, message: error.message, details: error.details });
      } else {
        console.error(error);
        sendJson(response, 500, { error: 'server_error', message: 'Something went wrong on this computer. Try again.' });
      }
    }
  });
  return server;
}
