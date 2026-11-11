const RESEND_DOMAINS_URL = 'https://api.resend.com/domains?limit=1';
const STATUS_CACHE_MS = 60_000;

function publicStatus(status) {
  return {
    providers: {
      email: { name: 'Resend', status },
      sms: { name: 'Phone/SMS provider', status: 'not_connected' },
      voice: { name: 'Phone/SMS provider', status: 'not_connected' },
    },
    contactCenter: {
      source: 'JAWN',
      status: 'adapted',
      mode: 'synthetic',
      capabilities: [
        'practice_queue',
        'hold_resume',
        'warm_transfer',
        'call_end',
        'callback_reminders',
        'draft_guidance',
        'compliance_status',
        'synthetic_performance',
      ],
      liveCallsEnabled: false,
    },
    liveDeliveryEnabled: false,
    callRecordingEnabled: false,
    liveDeliveryBlockedBy: [
      'Agency consent',
      'Approved retention policy',
      'Approved sender identity',
      'Operations approval',
    ],
    liveCallingBlockedBy: [
      'Connected phone/SMS provider',
      'Agency consent',
      'Approved retention policy',
      'Approved caller identity',
      'Operations approval',
    ],
  };
}

export function createCommunicationProviderStatus({
  env = process.env,
  fetchImpl = globalThis.fetch,
  clock = () => Date.now(),
  cacheMs = STATUS_CACHE_MS,
} = {}) {
  let cachedStatus = null;
  let cacheExpiresAt = 0;
  let inFlight = null;

  async function checkResend() {
    if (typeof env.RESEND_API_KEY !== 'string' || !env.RESEND_API_KEY) return 'not_configured';
    try {
      const response = await fetchImpl(RESEND_DOMAINS_URL, {
        method: 'GET',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          accept: 'application/json',
        },
        signal: AbortSignal.timeout(3_000),
      });
      await response.body?.cancel();
      if (response.ok) return 'connected';
      if (response.status === 401 || response.status === 403) return 'configured_unverified';
      return 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  async function overview() {
    if (cachedStatus && clock() < cacheExpiresAt) return cachedStatus;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      cachedStatus = publicStatus(await checkResend());
      cacheExpiresAt = clock() + cacheMs;
      return cachedStatus;
    })();
    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  }

  return { overview };
}
