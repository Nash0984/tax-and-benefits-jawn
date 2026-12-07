import { AppError } from '../errors.js';

const USERS_ENDPOINT = 'https://api.clerk.com/v1/users';
const CLERK_USER_ID = /^user_[A-Za-z0-9]{1,100}$/;
const MAX_SEARCH_LENGTH = 120;
const MAX_RESULTS = 25;
const fail = (status, code, message) => { throw new AppError(status, code, message); };

function identityFields(user) {
  if (!user || typeof user !== 'object' || Array.isArray(user)
    || typeof user.id !== 'string' || !CLERK_USER_ID.test(user.id)
    || typeof user.banned !== 'boolean' || typeof user.locked !== 'boolean') {
    fail(502, 'clerk_directory_response_invalid', 'The identity directory returned an incomplete user record.');
  }
  const firstName = typeof user.first_name === 'string' ? user.first_name.trim() : '';
  const lastName = typeof user.last_name === 'string' ? user.last_name.trim() : '';
  const username = typeof user.username === 'string' ? user.username.trim() : '';
  const displayName = [firstName, lastName].filter(Boolean).join(' ') || username || 'Clerk account';
  const email = Array.isArray(user.email_addresses)
    ? user.email_addresses.find((entry) => entry?.id === user.primary_email_address_id) : null;
  const phone = Array.isArray(user.phone_numbers)
    ? user.phone_numbers.find((entry) => entry?.id === user.primary_phone_number_id) : null;
  const primaryContact = email && typeof email.email_address === 'string'
    ? { type: 'email', value: email.email_address }
    : phone && typeof phone.phone_number === 'string'
      ? { type: 'phone', value: phone.phone_number } : null;
  return {
    id: user.id,
    displayName,
    primaryContact,
    banned: user.banned,
    locked: user.locked,
  };
}

export function createClerkIdentityDirectory({
  secretKey = process.env.CLERK_SECRET_KEY,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
} = {}) {
  async function users(parameters) {
    if (typeof secretKey !== 'string' || !secretKey.trim()) {
      fail(503, 'clerk_directory_unavailable', 'Clerk identity lookup is not configured in this environment.');
    }
    if (typeof fetchImpl !== 'function') {
      fail(503, 'clerk_directory_unavailable', 'Clerk identity lookup is not available in this environment.');
    }
    let response;
    try {
      response = await fetchImpl(`${USERS_ENDPOINT}?${parameters.toString()}`, {
        method: 'GET',
        headers: { accept: 'application/json', authorization: `Bearer ${secretKey}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      fail(503, 'clerk_directory_unavailable', 'Clerk could not be reached. Try identity lookup again.');
    }
    if (!response?.ok) {
      fail(503, 'clerk_directory_unavailable', 'Clerk identity lookup did not complete. Try again later.');
    }
    let result;
    try {
      result = await response.json();
    } catch {
      fail(502, 'clerk_directory_response_invalid', 'Clerk returned a response that could not be read.');
    }
    if (!Array.isArray(result) || result.length > MAX_RESULTS) {
      fail(502, 'clerk_directory_response_invalid', 'Clerk returned an unexpected identity list.');
    }
    return result.map(identityFields);
  }

  async function search(query, excludedIds = []) {
    if (typeof query !== 'string' || query.trim().length < 2
      || query.trim().length > MAX_SEARCH_LENGTH || /[\u0000-\u001f\u007f]/.test(query)) {
      fail(400, 'invalid_identity_search', 'Search with at least two characters and no more than 120.');
    }
    const parameters = new URLSearchParams({ query: query.trim(), limit: String(MAX_RESULTS) });
    const excluded = new Set(Array.isArray(excludedIds) ? excludedIds : []);
    const identities = await users(parameters);
    return {
      identities: identities.filter((identity) => !excluded.has(identity.id)),
      moreMatchesPossible: identities.length === MAX_RESULTS,
    };
  }

  async function findByIds(ids) {
    if (!Array.isArray(ids) || ids.length > 3 || ids.some((id) => typeof id !== 'string' || !CLERK_USER_ID.test(id))) {
      fail(400, 'invalid_platform_identity', 'The owner account list contains an invalid Clerk identity.');
    }
    if (ids.length === 0) return [];
    const parameters = new URLSearchParams({ limit: String(MAX_RESULTS) });
    for (const id of ids) parameters.append('user_id', id);
    return users(parameters);
  }

  async function requireExistingUser(id) {
    if (typeof id !== 'string' || !CLERK_USER_ID.test(id)) {
      fail(400, 'invalid_platform_identity', 'Choose an existing Clerk identity.');
    }
    const parameters = new URLSearchParams({ limit: '1', user_id: id });
    const identity = (await users(parameters)).find((user) => user.id === id);
    if (!identity) fail(404, 'clerk_identity_not_found', 'That Clerk identity could not be found.');
    if (identity.banned || identity.locked) {
      fail(409, 'clerk_identity_unavailable', 'That Clerk identity is currently blocked from signing in.');
    }
    return identity;
  }

  return Object.freeze({ search, findByIds, requireExistingUser });
}
