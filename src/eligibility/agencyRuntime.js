import { createAgencyProfile, listAgencyProfiles } from './agencyProfile.js';

const AGENCY_ID = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const RULE_SET_ID = /^[a-z0-9][a-z0-9-]{1,126}[a-z0-9]$/;
const DNS_HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function invalid(message) {
  const error = new TypeError(message);
  error.code = 'invalid_agency_runtime';
  return error;
}

function normalizeHostname(value) {
  if (typeof value !== 'string') throw invalid('Agency hostnames must be strings.');
  const hostname = value.trim().toLowerCase().replace(/\.$/, '');
  if (!LOCAL_HOSTS.has(hostname) && !DNS_HOSTNAME.test(hostname)) {
    throw invalid('Agency hostnames must be exact DNS names or supported local hostnames.');
  }
  return hostname;
}

/** Bind synthetic agency profiles to exact hostnames and agency-specific contact settings. */
export function createAgencyRuntime({ profiles, runtime }) {
  const agencyProfiles = listAgencyProfiles(profiles);
  if (runtime === null || typeof runtime !== 'object' || Array.isArray(runtime)
    || Object.keys(runtime).some((key) => !['agencies', 'defaultAgencyId', 'neutralHostnames'].includes(key))) {
    throw invalid('Agency runtime configuration must contain agencies, defaultAgencyId, and optional neutralHostnames.');
  }
  if (!Array.isArray(runtime.agencies) || runtime.agencies.length === 0) {
    throw invalid('At least one runtime agency is required.');
  }

  const profileById = new Map(agencyProfiles.map((profile) => [profile.agencyId, profile]));
  const seenIds = new Set();
  const seenHosts = new Set();
  const seenInboundNumbers = new Set();
  const agencies = runtime.agencies.map((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)
      || Object.keys(item).some((key) => !['agencyId', 'helpPhone', 'hostnames', 'verifiedHostnames', 'partnerRuleSetId', 'medicaidPartnerRuleSetId', 'inboundPhoneNumbers', 'inboundSmsEnabled'].includes(key))
      || ['agencyId', 'helpPhone', 'hostnames', 'partnerRuleSetId'].some((key) => !(key in item))) {
      throw invalid('Each runtime agency must contain agencyId, hostnames, partnerRuleSetId, helpPhone, and optional inboundPhoneNumbers.');
    }
    if (typeof item.agencyId !== 'string' || !AGENCY_ID.test(item.agencyId) || seenIds.has(item.agencyId)) {
      throw invalid('Runtime agency IDs must be valid and unique.');
    }
    const profile = profileById.get(item.agencyId);
    if (!profile) throw invalid(`Runtime agency ${item.agencyId} has no validated profile.`);
    if (profile.environment !== 'synthetic') {
      throw invalid('Live profiles cannot be enabled for runtime data stores by this development app.');
    }
    if (!Array.isArray(item.hostnames) || item.hostnames.length === 0) {
      throw invalid(`Runtime agency ${item.agencyId} needs at least one exact hostname.`);
    }
    const hostnames = [...new Set(item.hostnames.map(normalizeHostname))];
    for (const hostname of hostnames) {
      if (seenHosts.has(hostname)) throw invalid(`Hostname ${hostname} is assigned to more than one agency.`);
      seenHosts.add(hostname);
    }
    const verifiedHostnames = item.verifiedHostnames ?? [];
    if (!Array.isArray(verifiedHostnames) || verifiedHostnames.length > 20
      || verifiedHostnames.some((hostname) => typeof hostname !== 'string'
        || hostname !== hostname.toLowerCase() || normalizeHostname(hostname) !== hostname
        || LOCAL_HOSTS.has(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.local')
        || ['.test', '.example', '.invalid'].some((suffix) => hostname.endsWith(suffix))
        || !hostname.includes('.'))
      || new Set(verifiedHostnames).size !== verifiedHostnames.length) {
      throw invalid(`Agency ${item.agencyId} verifiedHostnames must contain exact public DNS hostnames only.`);
    }
    for (const hostname of verifiedHostnames) {
      if (seenHosts.has(hostname)) throw invalid(`Hostname ${hostname} is assigned to more than one agency or duplicated.`);
      seenHosts.add(hostname);
    }
    if (typeof item.helpPhone !== 'string' || item.helpPhone.length > 100) {
      throw invalid(`Runtime agency ${item.agencyId} needs a helpPhone of at most 100 characters.`);
    }
    if (typeof item.partnerRuleSetId !== 'string' || !RULE_SET_ID.test(item.partnerRuleSetId)) {
      throw invalid(`Runtime agency ${item.agencyId} needs an explicit partner rule-set ID.`);
    }
    // Optional. Names the Medicaid community engagement rule file whose partnerRecords block the agency takes from
    // partners. Left out, the agency refuses Medicaid partner records.
    if (item.medicaidPartnerRuleSetId !== undefined
      && (typeof item.medicaidPartnerRuleSetId !== 'string' || !RULE_SET_ID.test(item.medicaidPartnerRuleSetId))) {
      throw invalid(`Runtime agency ${item.agencyId} has an invalid Medicaid partner rule-set ID.`);
    }
    const inboundPhoneNumbers = item.inboundPhoneNumbers ?? [];
    const inboundSmsEnabled = item.inboundSmsEnabled ?? false;
    if (!Array.isArray(inboundPhoneNumbers) || inboundPhoneNumbers.length > 100
      || new Set(inboundPhoneNumbers).size !== inboundPhoneNumbers.length
      || inboundPhoneNumbers.some((number) => typeof number !== 'string' || !/^\+[1-9]\d{7,14}$/.test(number)
        || seenInboundNumbers.has(number))
      || typeof inboundSmsEnabled !== 'boolean' || (inboundSmsEnabled && inboundPhoneNumbers.length === 0)) {
      throw invalid('Inbound SMS enablement and unique agency E.164 number bindings must be valid.');
    }
    inboundPhoneNumbers.forEach((number) => seenInboundNumbers.add(number));
    seenIds.add(item.agencyId);
    return Object.freeze({
      agencyId: item.agencyId,
      profile,
      hostnames: Object.freeze([...hostnames, ...verifiedHostnames]),
      verifiedHostnames: Object.freeze([...verifiedHostnames]),
      inboundPhoneNumbers: Object.freeze([...inboundPhoneNumbers]),
      inboundSmsEnabled,
      partnerRuleSetId: item.partnerRuleSetId,
      medicaidPartnerRuleSetId: item.medicaidPartnerRuleSetId ?? null,
      options: Object.freeze({ agencyName: profile.displayName, helpPhone: item.helpPhone }),
    });
  });

  if (runtime.defaultAgencyId !== null && !seenIds.has(runtime.defaultAgencyId)) throw invalid('defaultAgencyId must be null or name a configured runtime agency.');
  if (!Array.isArray(runtime.neutralHostnames ?? [])) throw invalid('neutralHostnames must be an array.');
  const neutralHostnames = [...new Set((runtime.neutralHostnames ?? []).map(normalizeHostname))];
  if (neutralHostnames.some((hostname) => seenHosts.has(hostname))) throw invalid('Neutral hostnames cannot be assigned to an agency.');
  return Object.freeze({
    defaultAgencyId: runtime.defaultAgencyId,
    neutralHostnames: Object.freeze(neutralHostnames),
    agencies: Object.freeze(agencies),
  });
}

/** Create a validated profile for existing single-agency callers and tests. */
export function createLegacyAgencyProfile(displayName) {
  return createAgencyProfile({
    agencyId: 'synthetic-demo',
    displayName: typeof displayName === 'string' && displayName.trim() ? displayName : 'Development Benefits Agency',
    stateCode: null,
    environment: 'synthetic',
    hostnames: ['localhost'],
    branding: { primaryColor: '#005EA8', accentColor: '#FFBE2E' },
    programs: {
      SNAP: { enabled: true, ieeAdapterId: 'synthetic-snap', ruleSetId: 'snap-fy2027-48-states-dc' },
      MEDICAID: { enabled: false, ieeAdapterId: null, ruleSetId: null },
    },
  });
}
