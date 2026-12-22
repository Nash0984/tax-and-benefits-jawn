import { MAXIMUM_DOCUMENT_BYTES } from '../../documents/documentStore.js';
import { APPLICANT_ABSOLUTE_TIMEOUT_MS } from '../../auth/applicantAuth.js';

export function registerApplicantRoutes({
  route,
  publicRoute,
  adminRoute,
  readJson,
  readBody,
  readCookie,
  limitRequest,
  signIns,
  applicantAuth,
  applications,
  codeDelivery,
  sessionCookie,
  applicantCookie,
  idOf,
}) {
  publicRoute('GET', '/api/applicant/session', async (_match, request) => ({
    status: 200,
    body: { application: applicantAuth.applicationForToken(readCookie(request, applicantCookie)) },
  }));
  publicRoute('POST', '/api/applicant/signin', async (_match, request) => {
    await limitRequest(signIns, request);
    const { applicationNumber, code } = await readJson(request);
    const result = applicantAuth.signIn(applicationNumber, code);
    return {
      status: 200,
      body: { applicationNumber: result.applicationNumber, expiresAt: result.expiresAt },
      headers: { 'set-cookie': sessionCookie(result.token, APPLICANT_ABSOLUTE_TIMEOUT_MS / 1000, applicantCookie) },
    };
  });
  publicRoute('POST', '/api/applicant/signout', async (_match, request) => {
    applicantAuth.signOut(readCookie(request, applicantCookie));
    return {
      status: 200,
      body: { signedOut: true },
      headers: { 'set-cookie': sessionCookie('', 0, applicantCookie) },
    };
  });

  route('POST', '/api/cases/([0-9]+)/applicant-access', async (match, _request, user) => ({
    status: 201, body: applicantAuth.issueCode(idOf(match), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/applicant-access/revoke', async (match, _request, user) => ({
    status: 200, body: applicantAuth.revoke(idOf(match), user.displayName),
  }));
  route('GET', '/api/cases/([0-9]+)/code-delivery', async (match, _request, user) => ({
    status: 200, body: codeDelivery.view(idOf(match), user),
  }));
  adminRoute('PUT', '/api/code-delivery/policy', async (_match, request, user) => ({
    status: 200, body: codeDelivery.updatePolicy(await readJson(request), user),
  }));
  route('POST', '/api/cases/([0-9]+)/code-delivery/destinations', async (match, request, user) => ({
    status: 201, body: codeDelivery.addDestination(idOf(match), await readJson(request), user),
  }));
  route('POST', '/api/cases/([0-9]+)/code-delivery/destinations/([a-fA-F0-9-]+)/verify', async (match, request, user) => ({
    status: 200, body: codeDelivery.verifyDestination(idOf(match), match[2], await readJson(request), user),
  }));
  route('POST', '/api/cases/([0-9]+)/code-delivery/destinations/([a-fA-F0-9-]+)/withdraw', async (match, request, user) => ({
    status: 200, body: codeDelivery.withdrawDestination(idOf(match), match[2], await readJson(request), user),
  }));
  route('POST', '/api/cases/([0-9]+)/code-delivery/send', async (match, request, user) => ({
    status: 201, body: await codeDelivery.send(idOf(match), await readJson(request), user),
  }));

  route('GET', '/api/applications/([0-9]+)', async (match) => ({
    status: 200, body: applications.getApplication(match[1]),
  }), 'applicant');
  route('GET', '/api/applications/([0-9]+)/documents', async (match) => ({
    status: 200, body: { documents: applications.listDocuments(match[1]) },
  }), 'applicant');
  route('POST', '/api/applications/([0-9]+)/income-consent', async (match, request) => ({
    status: 201,
    body: applications.grantIncomeConsent(match[1], await readJson(request)),
  }), 'applicant');
  route('POST', '/api/applications/([0-9]+)/income-consent/revoke', async (match, request) => ({
    status: 200,
    body: applications.revokeIncomeConsent(match[1], await readJson(request)),
  }), 'applicant');
  route('POST', '/api/applications/([0-9]+)/income-lookup', async (match, request) => ({
    status: 200,
    body: await applications.lookupEmployerRecord(match[1], await readJson(request)),
  }), 'applicant');
  route('POST', '/api/applications/([0-9]+)/documents', async (match, request) => {
    const buffer = await readBody(request, MAXIMUM_DOCUMENT_BYTES + 1024);
    let name = 'pay-stub';
    try {
      name = decodeURIComponent(request.headers['x-file-name'] ?? name);
    } catch {
      name = 'pay-stub';
    }
    return {
      status: 201,
      body: applications.saveDocument(match[1], buffer, name, request.headers['x-income-consent-id']),
    };
  }, 'applicant');
  route('POST', '/api/applications/([0-9]+)/income', async (match, request) => ({
    status: 201,
    body: await applications.submitIncome(match[1], await readJson(request), { requestId: request.requestId }),
  }), 'applicant');
}
