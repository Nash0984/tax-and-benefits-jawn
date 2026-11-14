import { PERSON_ABSOLUTE_TIMEOUT_MS } from '../../auth/personAuth.js';

// Shared by every program-specific person workflow, not gated on SNAP partners.
export function registerPersonSessionRoutes({ publicRoute, personRoute, personAuth, readCookie, readJson,
  cookieName, sessionCookie, sessionInfo, limitSignIn }) {
  publicRoute('GET', '/api/person/session', async (_match, request) => ({
    status: 200, body: { ...sessionInfo(), person: personAuth.personForToken(readCookie(request, cookieName)) },
  }));
  publicRoute('POST', '/api/person/signin', async (_match, request) => {
    limitSignIn(request);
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
