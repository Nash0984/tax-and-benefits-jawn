const DEFAULT_RETURN_PATH = '/caseworker.html';

/**
 * Keep sign-in return navigation on a single, same-origin page path.
 * Query-string values are untrusted even when read through URLSearchParams.
 */
export function safeReturnPath(candidate) {
  return typeof candidate === 'string'
    && /^\/[A-Za-z0-9._-]*$/.test(candidate)
    && candidate !== '/signin.html'
    ? candidate
    : DEFAULT_RETURN_PATH;
}
