import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommunicationProviderStatus } from '../src/messaging/communicationProviderStatus.js';

test('provider status ignores a legacy Resend account credential and keeps live features disabled', async () => {
  let requests = 0;
  const service = createCommunicationProviderStatus({
    env: { RESEND_API_KEY: 'unused-synthetic-legacy-key' },
    fetchImpl: async () => { requests += 1; throw new Error('must not be called'); },
  });

  const result = await service.overview();
  assert.equal(requests, 0);
  assert.equal(result.providers.email.status, 'not_configured');
  assert.equal(result.providers.sms.status, 'not_configured');
  assert.equal(result.providers.voice.status, 'not_configured');
  assert.equal(result.providers.sms.name, 'Telnyx');
  assert.equal(result.providers.voice.name, 'Telnyx');
  assert.equal(result.providers.email.scope, 'staff_invitations_only');
  assert.equal(result.contactCenter.source, 'Built-in contact-center controls');
  assert.equal(result.contactCenter.status, 'adapted');
  assert.equal(result.contactCenter.mode, 'synthetic');
  assert.equal(result.contactCenter.liveCallsEnabled, false);
  assert.equal(result.liveDeliveryEnabled, false);
  assert.equal(result.liveCallingEnabled, false);
  assert.equal(result.callRecordingEnabled, false);
  assert.equal(result.callTranscriptionEnabled, false);
  assert.equal(result.channelCapabilities.email.capability, 'synthetic_only');
  assert.equal(result.channelCapabilities.sms.capability, 'inbound_sms_adapter');
  assert.equal(result.channelCapabilities.email.authorization.consent, 'not_recorded');
  assert.equal(result.channelCapabilities.email.authorization.retention, 'not_approved');
  assert.equal(result.channelCapabilities.email.authorization.liveDeliveryAuthorized, false);
  assert.equal(result.channelCapabilities.chat.capability, 'synthetic_only');
  assert.equal(result.channelCapabilities.phone.capability, 'practice_only');
  assert.equal(result.connectionScope, 'platform');
  assert.equal(result.authorizationScope, 'per_agency');
  assert.equal(result.channelCapabilities.sms.authorization.scope, 'per_agency');
  assert.equal(result.channelCapabilities.phone.authorization.identityType, 'caller');
  assert.equal(result.channelCapabilities.phone.authorization.identity, 'not_approved');
  assert.equal(result.channelCapabilities.mail.capability, 'synthetic_only');
  assert.equal(result.channelCapabilities.push.capability, 'not_implemented');
  assert.equal(result.channelCapabilities.inApp.capability, 'staff_workspace_only');
  assert.deepEqual(result.liveDeliveryBlockedBy, [
    'Approved provider connection for the channel',
    'Channel- and purpose-specific agency consent',
    'Approved retention policy',
    'Approved sender identity',
    'Operations approval',
  ]);
  assert.deepEqual(result.liveCallingBlockedBy, [
    'Approved voice provider connection',
    'Channel- and purpose-specific agency consent',
    'Approved retention policy',
    'Approved caller identity',
    'Operations approval',
  ]);
});

test('platform provider status reports configuration without claiming an agency was verified', async () => {
  let requests = 0;
  const service = createCommunicationProviderStatus({
    env: {},
    staffInvitationDomainsConfigured: true,
    fetchImpl: async () => { requests += 1; throw new Error('must not be called'); },
  });

  const result = await service.overview();
  assert.equal(requests, 0);
  assert.equal(result.providers.email.status, 'configured_unverified');
  assert.equal(result.channelCapabilities.email.providerKey, 'email');
  assert.equal(result.liveDeliveryEnabled, false);
  assert.equal(result.liveCallingEnabled, false);
  assert.equal(result.contactCenter.liveCallsEnabled, false);
});
