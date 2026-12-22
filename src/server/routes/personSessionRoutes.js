import { PERSON_ABSOLUTE_TIMEOUT_MS } from '../../auth/personAuth.js';

// Shared by every program-specific person workflow, not gated on SNAP partners.
export function registerPersonSessionRoutes({ publicRoute, personRoute, personAuth, residentAccounts,
  identityForRequest = () => null, readCookie, readJson, cookieName, sessionCookie, sessionInfo, limitSignIn }) {
  publicRoute('GET', '/api/person/session', async (_match, request) => {
    const legacyPerson = personAuth.personForToken(readCookie(request, cookieName));
    const residentPerson = !legacyPerson && identityForRequest(request)
      ? residentAccounts.personForClerk(identityForRequest(request)) : null;
    return {
      status: 200,
      body: { ...sessionInfo(), person: legacyPerson
        ?? (residentPerson ? { ...(residentPerson.personId ? { personId: residentPerson.personId } : {}), residentAccount: true } : null) },
    };
  });
  publicRoute('POST', '/api/person/signin', async (_match, request) => {
    await limitSignIn(request);
    const { personId, code } = await readJson(request);
    const result = personAuth.signIn(personId, code);
    return { status: 200, body: { personId: result.personId },
      headers: { 'set-cookie': sessionCookie(result.token, Math.floor(PERSON_ABSOLUTE_TIMEOUT_MS / 1000), cookieName) } };
  });
  personRoute('POST', '/api/person/signout', async (_match, request, person) => {
    personAuth.signOut(readCookie(request, cookieName), person);
    return { status: 200, body: { signedOut: true }, headers: { 'set-cookie': sessionCookie('', 0, cookieName) } };
  });
}
