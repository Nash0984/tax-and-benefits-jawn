export const CONTACT_CENTER_CHANNELS = Object.freeze([
  { id: 'email', label: 'Email' },
  { id: 'sms', label: 'Text messaging' },
  { id: 'voice', label: 'Phone calls' },
  { id: 'chat', label: 'Web or app chat' },
  { id: 'mail', label: 'Postal mail' },
  { id: 'push', label: 'Push notifications' },
  { id: 'inApp', label: 'Applicant in-app inbox' },
]);

const provider = (id, name, channels, category, appAdapter, fit) =>
  Object.freeze({ id, name, channels: Object.freeze(channels), category, appAdapter, fit, enablesContactCenter: false });

export const CONTACT_CENTER_PROVIDERS = Object.freeze([
  provider('telnyx', 'Telnyx', ['sms', 'voice'], 'Communications API', 'Read-only account check only', 'Voice and SMS transport candidate; no send, receive, or call adapter in this app.'),
  provider('agentphone', 'AgentPhone', ['sms', 'voice'], 'Communications API / assistant MCP', 'No app adapter; MCP is assistant-only', 'Voice and messaging tools exist, but the app cannot call its MCP and has no API connection.'),
  provider('twilio', 'Twilio', ['sms', 'voice'], 'Communications API / assistant MCP', 'No app adapter; MCP is assistant-only', 'Voice and SMS APIs fit those channels; app delivery and event handling are not implemented.'),
  provider('bandwidth', 'Bandwidth', ['sms', 'voice'], 'Communications API', 'No app adapter', 'Voice, messaging, and number APIs; account setup and app adapter remain.'),
  provider('plivo', 'Plivo', ['sms', 'voice'], 'Communications API', 'No app adapter', 'Voice and messaging APIs; feature availability and account tier need confirmation.'),
  provider('vonage', 'Vonage', ['sms', 'voice'], 'Communications API', 'No app adapter', 'Separate voice and messaging APIs; app adapter remains.'),
  provider('sinch', 'Sinch', ['sms', 'chat'], 'Multichannel messaging API', 'No app adapter', 'Unified digital messaging API; its Conversation API is not a voice transport.'),
  provider('bird', 'Bird', ['email', 'sms', 'chat'], 'Multichannel messaging API', 'No app adapter', 'Messaging and channel APIs; not a complete contact-center adapter here.'),
  provider('unipile', 'Unipile', ['email', 'sms', 'chat'], 'Unified messaging API', 'No app adapter', 'Email and messaging aggregation; provider coverage and agency suitability need review.'),
  provider('mobile-text-alerts', 'Mobile Text Alerts', ['sms'], 'SMS messaging API', 'No app adapter', 'SMS communications service; no app integration or voice adapter.'),
  provider('salesmsg', 'Salesmsg', ['sms'], 'SMS messaging API', 'No app adapter', 'SMS conversations and sending; not connected to the existing queue.'),
  provider('braze', 'Braze', ['email', 'sms', 'push'], 'Customer messaging API', 'No app adapter', 'Campaign and customer messaging platform; not a human-agent queue adapter.'),
  provider('customer-io', 'Customer.io', ['email', 'sms', 'push'], 'Customer messaging API', 'No app adapter', 'Automated customer messaging; not a human-agent queue adapter.'),
  provider('ringcentral', 'RingCentral', ['email', 'sms', 'voice', 'chat'], 'Communications / contact center API', 'No app adapter', 'Potential multi-channel communications suite; app connection and channel behavior need evaluation.'),
  provider('dialpad', 'Dialpad', ['voice', 'sms'], 'Phone/contact center API', 'No app adapter', 'Call APIs may support voice workflows; app-side queue, consent, and event integration remain.'),
  provider('aircall', 'Aircall', ['voice'], 'Phone/contact center API', 'No app adapter', 'Phone system API; does not cover the whole multichannel queue by itself.'),
  provider('retell-ai', 'Retell AI', ['voice'], 'AI voice agent API', 'No app adapter', 'AI calling platform; it does not replace the app’s human-agent queue or tenant controls.'),
  provider('bland-ai', 'Bland AI', ['voice'], 'AI voice agent API', 'No app adapter', 'AI calling platform; it does not replace the app’s human-agent queue or tenant controls.'),
  provider('callrail', 'CallRail', ['voice', 'sms'], 'Call tracking API', 'No app adapter', 'Call and message tracking is not itself a delivery adapter for the contact center.'),
  provider('resend', 'Resend', ['email'], 'Transactional email API', 'Staff invitations only', 'Staff invitation domains are verified per agency before sending; there is no applicant support inbox or contact-center email adapter.'),
  provider('sendgrid', 'SendGrid', ['email'], 'Transactional email API', 'No app adapter', 'Email sending API; no app adapter for applicant support conversations.'),
  provider('mailersend', 'MailerSend', ['email'], 'Transactional email API', 'No app adapter', 'Email sending API; no app adapter for applicant support conversations.'),
  provider('brevo', 'Brevo', ['email', 'sms'], 'Marketing and messaging API', 'No app adapter', 'Messaging and campaign tools; human-agent queue integration remains.'),
  provider('agentmail', 'AgentMail', ['email'], 'Email API / assistant MCP', 'No app adapter; MCP is assistant-only', 'Agent inbox and email functions; not wired to this app or its tenant queue.'),
  provider('superhuman', 'Superhuman', ['email'], 'Personal email / assistant MCP', 'No app API adapter; MCP is assistant-only', 'Personal mail assistant tools are not an agency-owned shared inbox integration.'),
  provider('gmail', 'Gmail', ['email'], 'Email API', 'No app adapter', 'Email API option; not connected to this app or contact-center queue.'),
  provider('outlook', 'Microsoft Outlook', ['email'], 'Email API', 'No app adapter', 'Email API option; not connected to this app or contact-center queue.'),
  provider('front', 'Front', ['email', 'chat'], 'Shared support inbox API', 'No app adapter', 'Could provide shared conversation workflows; tenant model and app adapter need evaluation.'),
  provider('missive', 'Missive', ['email', 'chat'], 'Shared inbox API', 'No app adapter', 'Could provide shared conversation workflows; tenant model and app adapter need evaluation.'),
  provider('intercom', 'Intercom', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Support conversations API; not connected or mapped to the app queue.'),
  provider('plain', 'Plain', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Support API; not connected or mapped to the app queue.'),
  provider('zendesk', 'Zendesk', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Ticket and support workflow API; not connected or mapped to the app queue.'),
  provider('zoho-desk', 'Zoho Desk', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Support API; not connected or mapped to the app queue.'),
  provider('atlas-so', 'Atlas.so', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Support sessions and conversations API; not connected or mapped to the app queue.'),
  provider('helpscout', 'Help Scout', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Mailbox and conversation API; not connected or mapped to the app queue.'),
  provider('gorgias', 'Gorgias', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Support ticket and message API; not connected or mapped to the app queue.'),
  provider('dixa', 'Dixa', ['email', 'voice', 'chat'], 'Contact center API', 'No app adapter', 'Contact-center API candidate; integration and tenant fit need evaluation.'),
  provider('kustomer', 'Kustomer', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Customer conversation API; not connected or mapped to the app queue.'),
  provider('pylon', 'Pylon', ['email', 'chat'], 'Support inbox API', 'No app adapter', 'Support issue and message API; not connected or mapped to the app queue.'),
  provider('whatsapp-business', 'WhatsApp Business', ['chat'], 'Messaging API', 'No app adapter', 'Channel-specific messaging API; requires its own app integration and agency approvals.'),
  provider('onesignal', 'OneSignal', ['email', 'sms', 'push'], 'Notification API', 'No app adapter', 'Notification delivery can support push or campaigns; it is not a human-agent inbox.'),
  provider('local-synthetic', 'Built-in contact center', ['email', 'sms', 'voice', 'chat', 'mail'], 'Existing app code', 'Practice queue and call controls', 'Enables demonstrations with fictional interactions only; no external delivery or applicant inbox.'),
]);

export const CONTACT_CENTER_CHANNEL_IDS = Object.freeze(CONTACT_CENTER_CHANNELS.map(({ id }) => id));

export function contactCenterProviderReport(communications, selections = {}) {
  const appStatus = (id) => {
    if (id === 'local-synthetic') return 'not_applicable';
    if (id === 'telnyx') return communications?.providers?.voice?.status ?? 'not_configured';
    if (id === 'resend') return communications?.providers?.email?.status ?? 'unavailable';
    return 'not_connected';
  };
  const appStatusLabel = (id, status) => {
    if (id === 'none') return 'No external provider selected';
    if (id === 'telnyx' && status === 'connected') return 'API access verified for read-only check only';
    if (id === 'resend' && status === 'connected') return 'API access verified; staff invitations only';
    if (id === 'local-synthetic') return 'Built into this app; synthetic records only';
    const labels = {
      not_configured: 'Not configured in this app',
      configured_unverified: 'Key configured; API not verified',
      unavailable: 'App connection status unavailable',
      not_connected: 'Not connected to this app',
    };
    return labels[status] ?? 'App connection status not reported';
  };
  return {
    scope: 'platform_default_selection_only',
    scopeLabel: 'Platform-wide preference only; each agency still needs its own approvals.',
    connectionSource: 'Application connection status; Replit assistant MCP connections do not connect application code.',
    coverageNote: 'Candidate channel coverage is preliminary; confirm the provider plan, region, and account capabilities before relying on it.',
    liveDeliveryEnabled: false,
    liveCallingEnabled: false,
    recordingEnabled: false,
    channels: CONTACT_CENTER_CHANNELS.map((channel) => ({
      ...channel,
      selectedProviderId: selections[channel.id] ?? (channel.id === 'sms' || channel.id === 'voice' ? 'telnyx' : 'none'),
      options: [
        { id: 'none', name: 'No provider selected', channels: [channel.id], category: 'No provider', appAdapter: 'No adapter', fit: 'No external provider is selected.', enablesContactCenter: false, appConnectionStatus: 'not_applicable', appConnectionLabel: 'No external provider selected' },
        ...CONTACT_CENTER_PROVIDERS.filter(({ channels }) => channels.includes(channel.id)).map((entry) => ({
          ...entry,
          appConnectionStatus: appStatus(entry.id),
          appConnectionLabel: appStatusLabel(entry.id, appStatus(entry.id)),
        })),
      ],
    })),
  };
}
