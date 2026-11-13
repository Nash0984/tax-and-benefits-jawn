// Account access only. Deliberately exposes no send, dial, purchase, or recording operation.
const PHONE_NUMBERS_URL = 'https://api.telnyx.com/v2/phone_numbers?page%5Bsize%5D=1';

export function createTelnyxConnection({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  async function check() {
    const key = env.TELNYX_API_KEY;
    if (typeof key !== 'string' || !key.trim()) return 'not_configured';
    if (/[\r\n]/.test(key)) return 'configured_unverified';
    try {
      const response = await fetchImpl(PHONE_NUMBERS_URL, {
        method: 'GET',
        headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(3_000),
      });
      // Never parse, retain, return, or log numbers, account fields, or error bodies.
      await response.body?.cancel();
      if (response.ok) return 'connected';
      if (response.status === 401 || response.status === 403) return 'configured_unverified';
      return 'unavailable';
    } catch {
      return 'unavailable';
    }
  }
  return Object.freeze({ check });
}
