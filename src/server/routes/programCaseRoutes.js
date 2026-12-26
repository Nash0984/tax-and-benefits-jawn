import { requireHttpsForExternalHost } from '../httpHelpers.js';
import { canPublishAgencyReferences } from './programReferencePublicationRoutes.js';

export function registerProgramCaseRoutes({ route: register, adminRoute, publicRoute, personRoute, cases, qcCorrections, agencyRuntime,
  readJson, readBody, maximumDocumentBytes, trustProxy = false }) {
  const base = '/api/program-cases';
  const item = `${base}/([a-f0-9-]{36})`;
  const event = `${item}/lifecycle-events/([a-f0-9-]{36})`;
  const evidence = `${event}/evidence/([a-f0-9-]{36})`;
  const access = () => agencyRuntime().programAccess;
  const route = (method, path, handler) => register(method, path, (match, request, user) => {
    if (path.startsWith(item)) access().requireCase(match[1]);
    return handler(match, request, user);
  });
  const own = `/api/person/program-cases/([a-f0-9-]{36})`;
  const ownEvent = `${own}/lifecycle-events/([a-f0-9-]{36})`;
  const ownEvidence = `${ownEvent}/evidence/([a-f0-9-]{36})`;
  const staffCase = (view, user, status = 200) => {
    const coverage = view.policyComparison?.referenceCoverage;
    return { status, body: coverage ? { ...view, policyComparison: { ...view.policyComparison,
      referenceCoverage: { ...coverage, canPublishAgencyReferences: canPublishAgencyReferences(agencyRuntime(), user) },
    } } : view };
  };
  route('GET', `${base}/catalog`, async () => ({
    status: 200, body: { ...cases.catalog(), assignedProgramCodes: access().currentCodes() },
  }));
  route('GET', `${base}/policies`, async () => ({ status: 200, body: cases.policyList() }));
  route('GET', `${base}/deadlines`, async () => ({ status: 200, body: cases.listLifecycleDeadlines() }));
  route('GET', `${base}/lifecycle-queue`, async (_match, request) => {
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    return { status: 200, body: cases.listLifecycleQueue({
      status: query.get('status') ?? 'all', sort: query.get('sort') ?? 'due_asc',
      due: query.get('due') ?? 'all', dueFrom: query.get('dueFrom') ?? '', dueTo: query.get('dueTo') ?? '',
    }) };
  });
  route('GET', `${base}/renewal-report`, async (_match, request) => {
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    return { status: 200, body: cases.renewalReport({
      programCode: query.get('programCode') ?? '',
      from: query.get('from') ?? '',
      to: query.get('to') ?? '',
    }) };
  });
  const policies = '/api/admin/program-policies';
  adminRoute('POST', policies, async (_match, request, user) => ({ status: 201, body: cases.policyStage(await readJson(request), user) }));
  adminRoute('POST', '/api/admin/program-lifecycle-deadlines', async (_match, request, user) => ({
    status: 201, body: cases.configureLifecycleDeadline(await readJson(request), user),
  }));
  route('GET', `${base}/emergency-orders`, async (_match, _request, user) => ({ status: 200, body: cases.listEmergencyOrders(user) }));
  const orders = '/api/admin/program-emergency-orders';
  adminRoute('POST', orders, async (_match, request, user) => ({ status: 201, body: cases.recordEmergencyOrder(await readJson(request), user) }));
  adminRoute('POST', `${orders}/preview`, async (_match, request, user) => ({
    status: 200, body: cases.previewEmergencyOrder(await readJson(request), user),
  }));
  adminRoute('POST', `${orders}/([a-f0-9-]{36})/approvals`, async (match, request, user) => ({
    status: 201, body: cases.recordEmergencyOrderApproval(match[1], await readJson(request), user),
  }));
  adminRoute('POST', `${orders}/([a-f0-9-]{36})/end`, async (match, request, user) => ({
    status: 200, body: cases.endEmergencyOrder(match[1], await readJson(request), user),
  }));
  for (const action of ['test', 'activate']) {
    adminRoute('POST', `${policies}/([a-f0-9-]{36})/${action}`, async (match, request, user) => ({
      status: 200, body: await cases[action === 'test' ? 'policyTest' : 'policyActivate'](match[1], await readJson(request), user),
    }));
  }
  route('GET', base, async (_match, request) => {
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    return { status: 200, body: cases.list({
      policyReview: query.get('policyReview') ?? 'all',
      evidenceReview: query.get('evidenceReview') ?? 'all',
    }) };
  });
  route('GET', '/api/program-case-appeals', async () => ({ status: 200, body: cases.appealQueue() }));
  route('POST', '/api/program-case-appeals/([a-f0-9-]{36})/review', async (match, request, user) => ({
    status: 200, body: cases.reviewAppeal(match[1], await readJson(request), user),
  }));
  route('POST', base, async (_match, request, user) => ({ status: 201, body: cases.create(await readJson(request), user) }));
  route('GET', `${item}/ex-parte-renewal-groups`, async (match, request) => {
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    return {
      status: 200,
      body: await cases.listExParteRenewalGroups(match[1], query.get('on') ?? ''),
    };
  });
  route('POST', `${item}/ex-parte-renewals`, async (match, request, user) => ({
    status: 201, body: await cases.startExParteRenewal(match[1], await readJson(request), user),
  }));
  route('POST', `${event}/ex-parte-review`, async (match, request, user) => ({
    status: 200, body: await cases.rerunExParteReview(match[1], match[2], await readJson(request), user),
  }));
  route('POST', `${event}/status`, async (match, request, user) => ({
    status: 200, body: cases.updateLifecycleStatus(match[1], match[2], await readJson(request), user),
  }));
  route('POST', `${event}/evaluate`, async (match, request, user) => ({
    status: 200, body: await cases.evaluateLifecycleEvent(match[1], match[2], await readJson(request), user),
  }));
  route('POST', `${event}/evidence/([a-f0-9-]{36})/review`, async (match, request, user) => ({
    status: 200, body: cases.reviewLifecycleEvidence(match[1], match[2], match[3], await readJson(request), user),
  }));
  route('GET', `${evidence}/file`, async (match, _request, user) => {
    const file = cases.readLifecycleEvidence(match[1], match[2], match[3], null, user);
    const fileName = file.name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120) || 'evidence';
    return { status: 200, raw: file.raw, headers: { 'content-type': file.contentType,
      'content-disposition': `attachment; filename="${fileName}"`, 'cache-control': 'no-store' } };
  });
  route('POST', `${item}/notices`, async (match, request, user) => ({
    status: 201, body: cases.createNotice(match[1], await readJson(request), user),
  }));
  for (const [path, method, status] of [['revisions', 'reviseNotice', 201], ['submit', 'submitNotice', 200], ['review', 'reviewNotice', 200]]) {
    route('POST', `${item}/notices/([a-f0-9-]{36})/${path}`, async (match, request, user) => {
      const body = await readJson(request);
      access().requireNoticeCase(match[1], match[2]);
      return { status, body: cases[method](match[2], body, user) };
    });
  }
  route('GET', item, async (match, _request, user) => {
    const view = cases.read(match[1], user);
    const corrections = qcCorrections.forCase(match[1], user);
    return staffCase(corrections.length ? { ...view, qcCorrections: corrections } : view, user);
  });
  route('PUT', `${item}/facts`, async (match, request, user) => staffCase(cases.saveFacts(match[1], await readJson(request), user), user));
  for (const [path, method] of [['evaluate', 'evaluate'], ['decision', 'decide'], ['submit', 'submit']]) {
    route('POST', `${item}/${path}`, async (match, request, user) =>
      staffCase(await cases[method](match[1], await readJson(request), user), user));
  }
  route('POST', `${item}/access-code`, async (match, _request, user) => ({ status: 201, body: cases.issueCode(match[1], user) }));
  route('POST', `${item}/policy`, async (match, request, user) => ({ status: 200, body: cases.bindPolicy(match[1], await readJson(request), user) }));
  route('POST', `${item}/information-requests`, async (match, request, user) =>
    staffCase(cases.requestInformation(match[1], await readJson(request), user), user, 201));
  route('POST', `${item}/information-requests/([a-f0-9-]{36}|retained-[a-f0-9-]{36})/response`, async (match, request, user) =>
    staffCase(cases.respondInformation(match[1], match[2], await readJson(request), user), user));
  publicRoute('POST', '/api/partner/program-evidence', async (_match, request) => {
    requireHttpsForExternalHost(request, trustProxy);
    return { status: 201, body: cases.submitPartnerEvidence(await readJson(request)) };
  });
  route('POST', `${item}/evidence/([a-f0-9-]{36})/review`, async (match, request, user) =>
    staffCase(cases.reviewEvidence(match[1], match[2], await readJson(request), user), user));
  const applicant = '/api/person/program-cases';
  personRoute('GET', applicant, async (_match, _request, person) => {
    if (!Array.isArray(person.residentCaseLinks)) return { status: 200, body: cases.applicantList(person) };
    const linked = person.residentCaseLinks.map(({ caseId, personId }) => {
      const view = cases.applicantRead(caseId, { personId });
      return {
        id: view.id, reference: view.reference, programCode: view.programCode,
        jurisdictionCode: view.jurisdictionCode, state: view.state, version: view.version,
        updatedAt: view.updatedAt, workflowState: view.workflowState,
        nextStep: view.noticeSummary?.unreadCount ? 'Review the new notice in this program case.' : view.nextStep,
        noticeSummary: view.noticeSummary,
        lifecycleEvents: view.lifecycleEvents
          .map(({ id, eventType, status, dueOn, updatedAt }) => ({ id, eventType, status, dueOn, updatedAt })),
      };
    });
    return { status: 200, body: { cases: linked } };
  });
  personRoute('POST', `${own}/notices/([a-f0-9-]{36})/receipt`, async (match, request, person) => ({
    status: 200, body: cases.recordNoticeLocalReceipt(match[1], match[2], await readJson(request), person),
  }));
  personRoute('POST', `${own}/notices/([a-f0-9-]{36})/appeal`, async (match, request, person) => ({
    status: 201, body: cases.createAppeal(match[1], match[2], await readJson(request), person),
  }));
  personRoute('POST', `${own}/appeals/([a-f0-9-]{36})/response`, async (match, request, person) => ({
    status: 200, body: cases.respondToAppeal(match[2], await readJson(request), person, match[1]),
  }));
  personRoute('POST', '/api/person/program-case-appeals/([a-f0-9-]{36})/response', async (match, request, person) => ({
    status: 200, body: cases.respondToAppeal(match[1], await readJson(request), person),
  }));
  personRoute('GET', own, async (match, _request, person) => ({ status: 200, body: cases.applicantRead(match[1], person) }));
  personRoute('POST', `${own}/evidence`, async (match, request, person) => ({
    status: 201, body: cases.submitResidentEvidence(match[1], await readJson(request), person),
  }));
  personRoute('POST', `${own}/lifecycle-events`, async (match, request, person) => ({
    status: 201, body: cases.createLifecycleEvent(match[1], await readJson(request), person),
  }));
  personRoute('PUT', ownEvent, async (match, request, person) => ({
    status: 200, body: cases.saveLifecycleEvent(match[1], match[2], await readJson(request), person),
  }));
  personRoute('POST', `${ownEvent}/submit`, async (match, request, person) => ({
    status: 200, body: cases.submitLifecycleEvent(match[1], match[2], await readJson(request), person),
  }));
  personRoute('POST', `${ownEvent}/evidence`, async (match, request, person) => {
    const buffer = await readBody(request, maximumDocumentBytes + 1024);
    let name = 'evidence';
    try { name = decodeURIComponent(request.headers['x-file-name'] ?? name); } catch { /* Use a safe default. */ }
    return { status: 201, body: cases.addLifecycleEvidence(match[1], match[2], buffer, name,
      request.headers['x-evidence-type'], person) };
  });
  personRoute('GET', `${ownEvidence}/file`, async (match, _request, person) => {
    const file = cases.readLifecycleEvidence(match[1], match[2], match[3], person);
    const fileName = file.name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120) || 'evidence';
    return { status: 200, raw: file.raw, headers: { 'content-type': file.contentType,
      'content-disposition': `attachment; filename="${fileName}"`, 'cache-control': 'no-store' } };
  });
  personRoute('PUT', `${own}/facts`, async (match, request, person) => ({ status: 200, body: cases.applicantFacts(match[1], await readJson(request), person) }));
  personRoute('POST', `${own}/attest`, async (match, request, person) => ({ status: 200, body: cases.attest(match[1], await readJson(request), person) }));
  personRoute('POST', `${own}/file`, async (match, request, person) => ({ status: 200, body: cases.attest(match[1], await readJson(request), person) }));
  personRoute('POST', `${own}/information-requests/([a-f0-9-]{36}|retained-[a-f0-9-]{36})/response`, async (match, request, person) => ({
    status: 200, body: cases.applicantRespondInformation(match[1], match[2], await readJson(request), person),
  }));
}
