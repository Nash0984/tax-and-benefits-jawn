import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import {
  INVITATION_DOMAIN_PATH, isInvitationAgencyId, parseInvitationDomainBindings, RESEND_KEY, VERIFIER_TOKEN,
} from './invitationDomainBindings.js';

const RESEND_DOMAINS_URL = 'https://api.resend.com/domains/';

function respond(response, status, body) {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json',
    ...(status === 401 ? { 'www-authenticate': 'Bearer' } : {}),
    ...(status === 405 ? { allow: 'GET' } : {}),
  });
  response.end(JSON.stringify(body));
}

export function createInvitationDomainVerifierService({
  allowlist = process.env.INVITATION_DOMAIN_VERIFIER_AGENCIES,
  providerKey = process.env.INVITATION_DOMAIN_VERIFIER_RESEND_KEY,
  token = process.env.STAFF_INVITE_DOMAIN_VERIFIER_TOKEN,
  fetchImpl = globalThis.fetch,
} = {}) {
  let bindings;
  try {
    bindings = parseInvitationDomainBindings(allowlist);
    if (!bindings.size || !RESEND_KEY.test(providerKey) || !VERIFIER_TOKEN.test(token) || token === providerKey) {
      throw new TypeError();
    }
  } catch {
    throw new Error('The invitation domain verifier requires a distinct service token, a Resend domain-read credential, and an approved agency allowlist.');
  }
  const authorization = Buffer.from(`Bearer ${token}`);
  return createServer({ requestTimeout: 5_000, headersTimeout: 5_000 }, async (request, response) => {
    const supplied = Buffer.from(request.headers.authorization ?? '');
    if (supplied.length !== authorization.length || !timingSafeEqual(supplied, authorization)) {
      respond(response, 401, { error: 'verification_authentication_required' });
      return;
    }
    if (request.method !== 'GET') {
      respond(response, 405, { error: 'verification_method_not_allowed' });
      return;
    }
    const agencyId = request.url?.startsWith(INVITATION_DOMAIN_PATH) && request.url.slice(INVITATION_DOMAIN_PATH.length);
    const binding = isInvitationAgencyId(agencyId) && bindings.get(agencyId);
    if (!binding) {
      respond(response, 404, { error: 'invitation_domain_not_allowed' });
      return;
    }
    const { domain, domainId } = binding;
    try {
      const upstream = await fetchImpl(`${RESEND_DOMAINS_URL}${domainId}`, {
        method: 'GET',
        headers: { authorization: `Bearer ${providerKey}`, accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(3_000),
        redirect: 'error',
      });
      if (upstream.status !== 200) {
        await upstream.body?.cancel();
        if (upstream.status === 404) {
          respond(response, 404, { error: 'invitation_domain_unverified' });
          return;
        }
        throw new Error();
      }
      const checked = await upstream.json();
      if (checked.id !== domainId || checked.name !== domain || checked.status !== 'verified'
        || checked.capabilities?.sending !== 'enabled') {
        respond(response, 404, { error: 'invitation_domain_unverified' });
        return;
      }
    } catch {
      respond(response, 503, { error: 'invitation_domain_verification_unavailable' });
      return;
    }
    respond(response, 200, { agencyId, domain, domainId, status: 'verified', sending: 'enabled' });
  });
}
