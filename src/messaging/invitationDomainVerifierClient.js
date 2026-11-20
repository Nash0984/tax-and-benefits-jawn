import { INVITATION_DOMAIN_PATH, isInvitationAgencyId, VERIFIER_TOKEN } from './invitationDomainBindings.js';

export function createInvitationDomainVerifierClient({
  url = process.env.STAFF_INVITE_DOMAIN_VERIFIER_URL,
  token = process.env.STAFF_INVITE_DOMAIN_VERIFIER_TOKEN,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!url && !token) return null;
  let origin;
  try {
    const endpoint = new URL(url);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password
      || endpoint.href !== `${endpoint.origin}/` || !VERIFIER_TOKEN.test(token)) throw new TypeError();
    origin = endpoint.origin;
  } catch {
    throw new Error('Configure the invitation domain verifier with an HTTPS origin and a separate service token.');
  }

  return async function verifyInvitationDomain(agencyId, { domain, domainId }) {
    if (!isInvitationAgencyId(agencyId)) return false;
    try {
      const response = await fetchImpl(`${origin}${INVITATION_DOMAIN_PATH}${agencyId}`, {
        method: 'GET',
        headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(4_000),
        redirect: 'error',
      });
      if (response.status !== 200) {
        await response.body?.cancel();
        return false;
      }
      const checked = await response.json();
      return checked.agencyId === agencyId && checked.domain === domain && checked.domainId === domainId
        && checked.status === 'verified' && checked.sending === 'enabled';
    } catch {
      return false;
    }
  };
}
