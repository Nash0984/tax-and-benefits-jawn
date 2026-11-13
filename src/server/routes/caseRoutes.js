import { verifyAuditLog } from '../../audit/auditLog.js';
import { readDocumentAccessHistory } from '../../audit/documentAccessHistory.js';

function safeFileName(name) {
  return name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120);
}

export function registerCaseRoutes({
  route,
  readJson,
  idOf,
  cases,
  applications,
  rulesEngine,
  dbForRequest,
}) {
  route('GET', '/api/cases', async () => ({ status: 200, body: { cases: cases.listCases() } }));
  route('GET', '/api/cases/([0-9]+)', async (match) => {
    applications.expireDocuments();
    return { status: 200, body: cases.getCase(idOf(match)) };
  });
  route('GET', '/api/cases/([0-9]+)/document-access', async (match) => ({
    status: 200,
    body: readDocumentAccessHistory(dbForRequest, idOf(match)),
  }), 'admin');
  route('GET', '/api/cases/([0-9]+)/rules-evaluations/([a-f0-9-]{36})', async (match) => ({
    status: 200, body: rulesEngine.readRun(idOf(match), match[2]),
  }));
  route('GET', '/api/cases/([0-9]+)/income-ai-actions/([a-f0-9-]{36})', async (match) => ({
    status: 200, body: cases.getIncomeAiAction(idOf(match), match[2]),
  }));
  route('POST', '/api/cases/([0-9]+)/evaluate', async (match, _request, user) => ({
    status: 200, body: await cases.evaluateRules(idOf(match), user.displayName),
  }));
  route('PATCH', '/api/cases/([0-9]+)/household', async (match, request, user) => ({
    status: 200,
    body: cases.updateHousehold(idOf(match), await readJson(request), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/income/confirm', async (match, request, user) => ({
    status: 200,
    body: await cases.confirmIncome(idOf(match), await readJson(request), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/decision', async (match, request, user) => {
    const body = await readJson(request);
    const result = await cases.decide(idOf(match), { ...body, idempotencyKey: request.headers['idempotency-key'] }, user.displayName);
    return { status: result.replayed ? 200 : 201, body: result.case };
  });
  route('POST', '/api/cases/([0-9]+)/escalate', async (match, request, user) => ({
    status: 200,
    body: cases.escalate(idOf(match), await readJson(request), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/release', async (match, _request, user) => ({
    status: 200,
    body: cases.releaseEscalation(idOf(match), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/reopen', async (match, request, user) => ({
    status: 200,
    body: cases.reopen(idOf(match), await readJson(request), user.displayName),
  }));
  route('GET', '/api/audit/verify', async () => ({ status: 200, body: verifyAuditLog(dbForRequest) }));

  route('GET', '/api/documents/([0-9]+)', async (match, _request, user) => {
    const documentId = Number(match[1]);
    const document = applications.readDocument(documentId, user);
    return {
      status: 200,
      raw: document.raw,
      headers: {
        'content-type': document.content_type,
        'content-disposition': `inline; filename="${safeFileName(document.original_name)}"`,
        'content-security-policy': 'sandbox',
        'cache-control': 'no-store',
      },
    };
  });
}
