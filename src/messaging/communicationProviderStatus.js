import { createTelnyxConnection } from './telnyxConnection.js';

const RESEND_DOMAINS_URL = 'https://api.resend.com/domains?limit=1';
const STATUS_CACHE_MS = 60_000;

function publicStatus(status, telnyxStatus) {
  const providers = {
    email: { name: 'Resend', status, scope: 'staff_invitations_only' },
    sms: { name: 'Telnyx', status: telnyxStatus, scope: 'account_access_only' },
    voice: { name: 'Telnyx', status: telnyxStatus, scope: 'account_access_only' },
  };
  const pendingAuthorization = (identityType = 'sender') => ({
    scope: 'per_agency',
    consent: 'not_recorded',
    retention: 'not_approved',
    identityType,
    identity: 'not_approved',
    operations: 'not_approved',
    liveDeliveryAuthorized: false,
  });

  return {
    connectionScope: 'platform',
    authorizationScope: 'per_agency',
    providers,
    channelCapabilities: {
      email: {
        capability: 'synthetic_only',
        providerKey: 'email',
        authorization: pendingAuthorization(),
        detail: 'Support interactions are synthetic; Resend is used only for staff invitations.',
      },
      sms: {
        capability: 'inbound_sms_adapter',
        providerKey: 'sms',
        authorization: pendingAuthorization(),
        detail: 'Telnyx account access and agency approval are separate. Outbound delivery stays disabled; inbound SMS requires an explicit per-agency enablement and number binding.',
      },
      chat: {
        capability: 'synthetic_only',
        providerName: 'No live chat provider',
        providerStatus: 'not_connected',
        authorization: pendingAuthorization(),
        detail: 'The queue accepts synthetic chat records; no applicant-facing conversation inbox is connected.',
      },
      phone: {
        capability: 'practice_only',
        providerKey: 'voice',
        authorization: pendingAuthorization('caller'),
        detail: 'Telnyx account access is checked separately from each future agency’s approvals. Practice controls do not dial, record, or transcribe calls.',
      },
      mail: {
        capability: 'synthetic_only',
        providerName: 'No postal provider',
        providerStatus: 'not_connected',
        authorization: pendingAuthorization(),
        detail: 'The queue accepts synthetic postal-mail records; no mail is printed or dispatched.',
      },
      push: {
        capability: 'not_implemented',
        providerName: 'No push provider',
        providerStatus: 'not_connected',
        authorization: pendingAuthorization(),
        detail: 'This workspace has no applicant push-notification delivery path.',
      },
      inApp: {
        capability: 'staff_workspace_only',
        providerName: 'Built-in staff workspace',
        providerStatus: 'not_applicable',
        authorization: pendingAuthorization(),
        detail: 'The workspace is for staff; it is not an applicant in-app messaging inbox.',
      },
    },
    contactCenter: {
      source: 'JAWN-inspired controls and local support workspace',
      status: 'adapted',
      mode: 'synthetic',
      capabilities: [
        'multi_channel_interaction_queue',
        'interaction_assignment',
        'interaction_history',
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
    liveCallingEnabled: false,
    callRecordingEnabled: false,
    callTranscriptionEnabled: false,
    liveDeliveryBlockedBy: [
      'Approved provider connection for the channel',
      'Channel- and purpose-specific agency consent',
      'Approved retention policy',
      'Approved sender identity',
      'Operations approval',
    ],
    liveCallingBlockedBy: [
      'Approved voice provider connection',
      'Channel- and purpose-specific agency consent',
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
  const telnyx = createTelnyxConnection({ env, fetchImpl });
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
    if (cachedStatus && clock() < cacheExpiresAt) return structuredClone(cachedStatus);
    if (inFlight) return structuredClone(await inFlight);
    inFlight = (async () => {
      const [resendStatus, telnyxStatus] = await Promise.all([checkResend(), telnyx.check()]);
      cachedStatus = publicStatus(resendStatus, telnyxStatus);
      cacheExpiresAt = clock() + cacheMs;
      return cachedStatus;
    })();
    try {
      return structuredClone(await inFlight);
    } finally {
      inFlight = null;
    }
  }

  return { overview };
}
