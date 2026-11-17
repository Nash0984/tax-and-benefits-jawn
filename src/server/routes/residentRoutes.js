import { AppError } from '../../errors.js';

export function registerResidentRoutes({
  clerkRoute,
  residentAccounts,
  readJson,
  limitLink,
  identityForRequest,
}) {
  clerkRoute('GET', '/api/resident/account', async (_match, request) => ({
    status: 200,
    body: { account: residentAccounts.account(identityForRequest(request)) },
  }));
  clerkRoute('POST', '/api/resident/account', async (_match, request) => {
    limitLink(request);
    const body = await readJson(request);
    if (Object.keys(body).length)
      throw new AppError(
        400,
        'invalid_resident_account',
        'No fields are needed to open a resident account.',
      );
    return {
      status: 201,
      body: { account: residentAccounts.createAccount(identityForRequest(request)) },
    };
  });
  clerkRoute('GET', '/api/resident/workspace', async (_match, request) => ({
    status: 200,
    body: residentAccounts.workspace(identityForRequest(request)),
  }));
  clerkRoute('POST', '/api/resident/links', async (_match, request) => {
    limitLink(request);
    return {
      status: 201,
      body: residentAccounts.link(identityForRequest(request), await readJson(request)),
    };
  });
  clerkRoute(
    'DELETE',
    '/api/resident/links/(income|program-case)/([^/]+)',
    async (match, request) => {
      limitLink(request);
      let key;
      try {
        key = decodeURIComponent(match[2]);
      } catch {
        throw new AppError(400, 'invalid_case_link', 'Choose a valid linked record.');
      }
      return {
        status: 200,
        body: residentAccounts.unlink(identityForRequest(request), match[1], key),
      };
    },
  );
}
