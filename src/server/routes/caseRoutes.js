import { appendAudit, verifyAuditLog } from '../../audit/auditLog.js';
import { readDocumentAccessHistory } from '../../audit/documentAccessHistory.js';
import { AppError } from '../../errors.js';

function safeFileName(name) {
  return name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120);
}

export function registerCaseRoutes({
  route,
  readJson,
  idOf,
  cases,
  rulesEngine,
  dbForRequest,
  documentStoreForRequest,
}) {
  route('GET', '/api/cases', async () => ({ status: 200, body: { cases: cases.listCases() } }));
  route('GET', '/api/cases/([0-9]+)', async (match) => ({ status: 200, body: cases.getCase(idOf(match)) }));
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
    const row = dbForRequest.prepare('SELECT case_id, original_name, content_type, stored_name FROM documents WHERE id = ?').get(documentId);
    if (!row) throw new AppError(404, 'document_not_found', 'That document does not exist.');
    const raw = documentStoreForRequest.read(row.stored_name);
    appendAudit(dbForRequest, {
      actor: `staff:${user.id}`,
      event: 'document.read',
      caseId: row.case_id,
      details: { documentId },
    });
    return {
      status: 200,
      raw,
      headers: {
        'content-type': row.content_type,
        'content-disposition': `inline; filename="${safeFileName(row.original_name)}"`,
        'content-security-policy': 'sandbox',
        'cache-control': 'no-store',
      },
    };
  });
}
