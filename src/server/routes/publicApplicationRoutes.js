import { AppError } from '../../errors.js';

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export function registerPublicApplicationRoutes({
  publicRoute,
  benefitInterview,
  readCookie,
  readJson,
  cookieName,
  sessionCookie,
}) {
  const sessionToken = (request) => readCookie(request, cookieName);
  const root = '/api/public-applications';
  const draft = `${root}/([a-f0-9-]{36})`;

  publicRoute('GET', root, async (_match, request) => ({
    status: 200,
    body: benefitInterview.readPublic(sessionToken(request)),
  }));

  publicRoute('GET', `${root}/status`, async (_match, request) => ({
    status: 200,
    body: benefitInterview.publicStatus(sessionToken(request)),
  }));

  publicRoute('POST', root, async (_match, request) => {
    const body = await readJson(request);
    if (Object.keys(body).length) {
      throw new AppError(400, 'invalid_public_application', 'Start the application without sending form answers.');
    }
    const { token, ...application } = benefitInterview.beginPublic(sessionToken(request));
    return {
      status: 201,
      body: application,
      headers: {
        'set-cookie': sessionCookie(token, SESSION_MAX_AGE_SECONDS, cookieName),
      },
    };
  });

  publicRoute('PUT', draft, async (match, request) => ({
    status: 200,
    body: benefitInterview.savePublic(sessionToken(request), match[1], await readJson(request)),
  }));

  publicRoute('POST', `${draft}/submit`, async (match, request) => ({
    status: 200,
    body: benefitInterview.submitPublic(sessionToken(request), match[1], await readJson(request)),
  }));
}
