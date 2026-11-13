import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  contactCenterProviderReport,
  CONTACT_CENTER_CHANNELS,
  CONTACT_CENTER_PROVIDERS,
} from '../src/messaging/contactCenterProviderCatalog.js';

test('provider report lists channel candidates with app fit and connection separated', () => {
  const report = contactCenterProviderReport({
    providers: {
      email: { status: 'connected' },
      sms: { status: 'not_configured' },
      voice: { status: 'not_configured' },
    },
  }, { voice: 'bandwidth' });
  assert.deepEqual(report.channels.map(({ id }) => id), CONTACT_CENTER_CHANNELS.map(({ id }) => id));
  assert.match(report.scopeLabel, /each agency still needs its own approvals/);
  assert.equal(report.channels.find(({ id }) => id === 'voice').selectedProviderId, 'bandwidth');
  const telnyx = report.channels.find(({ id }) => id === 'voice').options.find(({ id }) => id === 'telnyx');
  assert.equal(telnyx.appConnectionStatus, 'not_configured');
  assert.equal(telnyx.appAdapter, 'Read-only account check only');
  assert.equal(telnyx.enablesContactCenter, false);
  const resend = report.channels.find(({ id }) => id === 'email').options.find(({ id }) => id === 'resend');
  assert.equal(resend.appConnectionStatus, 'connected');
  assert.equal(resend.appConnectionLabel, 'API access verified; staff invitations only');
  const agentMail = report.channels.find(({ id }) => id === 'email').options.find(({ id }) => id === 'agentmail');
  assert.equal(agentMail.appConnectionStatus, 'not_connected');
  assert.match(agentMail.appAdapter, /assistant-only/);
  assert.equal(report.liveDeliveryEnabled, false);
  assert.equal(report.liveCallingEnabled, false);
  assert.equal(report.recordingEnabled, false);
  const none = report.channels.find(({ id }) => id === 'email').options[0];
  assert.equal(none.category, 'No provider');
  assert.equal(none.appConnectionLabel, 'No external provider selected');
  assert.ok(CONTACT_CENTER_PROVIDERS.every(({ enablesContactCenter }) => enablesContactCenter === false));
});
