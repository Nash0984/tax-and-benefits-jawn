const AGENCY_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const DOMAIN_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const DOMAIN_LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
export const MAIL_DOMAIN = new RegExp(`^${DOMAIN_LABEL}(?:\\.${DOMAIN_LABEL})+$`, 'i');
export const INVITATION_DOMAIN_PATH = '/v1/invitation-domains/';
export const VERIFIER_TOKEN = /^[A-Za-z0-9_-]{32,256}$/;
export const RESEND_KEY = /^re_[A-Za-z0-9_-]{1,200}$/;

export function isInvitationAgencyId(value) {
  return typeof value === 'string' && AGENCY_ID.test(value);
}

export function parseInvitationDomainBindings(value, { delivery = false } = {}) {
  const input = JSON.parse(value);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError();
  const bindings = new Map();
  const domains = new Set();
  const domainIds = new Set();
  const keys = new Set();
  const fields = delivery ? 'apiKey,domain,domainId' : 'domain,domainId';
  for (const [agencyId, binding] of Object.entries(input)) {
    if (!isInvitationAgencyId(agencyId)
      || !binding || Object.keys(binding).sort().join(',') !== fields
      || typeof binding.domainId !== 'string' || !DOMAIN_ID.test(binding.domainId)
      || typeof binding.domain !== 'string' || !MAIL_DOMAIN.test(binding.domain) || binding.domain.length > 253
      || (delivery && (typeof binding.apiKey !== 'string' || !RESEND_KEY.test(binding.apiKey)))) throw new TypeError();
    const domain = binding.domain.toLowerCase();
    const domainId = binding.domainId.toLowerCase();
    if (domains.has(domain) || domainIds.has(domainId) || (delivery && keys.has(binding.apiKey))) throw new TypeError();
    domains.add(domain);
    domainIds.add(domainId);
    if (delivery) keys.add(binding.apiKey);
    bindings.set(agencyId, Object.freeze({ domain, domainId, ...(delivery ? { apiKey: binding.apiKey } : {}) }));
  }
  return bindings;
}
