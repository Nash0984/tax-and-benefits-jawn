import { api, h } from '/shared.js';
import { notice, text } from './ui.js';

const PROVIDER_CHANNEL_LABELS = {
  email: 'Email',
  sms: 'Text messaging',
  voice: 'Phone calls',
  chat: 'Web or app chat',
  mail: 'Postal mail',
  push: 'Push notifications',
  inApp: 'Applicant in-app inbox',
};

function providerStatusLabel(value) {
  const labels = {
    connected: 'Connected to this application',
    configured: 'Configured for this application',
    not_configured: 'Not configured in this application',
    not_connected: 'Not connected to this application',
    not_applicable: 'No external provider connection required',
    configured_unverified: 'Key configured; API not verified',
    unavailable: 'Application status unavailable',
    error: 'Application connection error',
  };
  return labels[value] || (value ? String(value).replaceAll('_', ' ') : 'Status not reported');
}

function providerRecord(provider) {
  const coveredChannels = Array.isArray(provider.channels)
    ? provider.channels.map((id) => PROVIDER_CHANNEL_LABELS[id] || id).join(', ')
    : 'Coverage not reported';
  const appAdapter = text(provider.appAdapter, 'Adapter status not reported');
  const status = text(provider.appConnectionStatus, 'unknown');
  const details = h('div', { class: 'owner-provider-option-details' },
    h('span', { class: 'owner-provider-category' }, text(provider.category, 'Provider category not reported')),
    h('p', { class: 'owner-provider-fit' }, text(provider.fit, 'Provider fit not reported.')),
    h('dl', { class: 'owner-provider-facts' },
      h('div', {}, h('dt', {}, 'Candidate channel coverage'), h('dd', {}, coveredChannels)),
      h('div', {}, h('dt', {}, 'App adapter readiness'), h('dd', {}, appAdapter)),
      h('div', {}, h('dt', {}, 'Application connection'), h('dd', { class: `owner-provider-connection is-${status}` }, providerStatusLabel(provider.appConnectionStatus)),
        h('span', { class: 'owner-provider-connection-note' }, text(provider.appConnectionLabel, 'Application status only; a separate assistant integration does not connect this application.'))),
      h('div', {}, h('dt', {}, 'Contact-center enablement'), h('dd', {}, provider.enablesContactCenter === true
        ? 'Enabled'
        : provider.enablesContactCenter === false ? 'Not enabled' : 'Not reported'))));
  return h('li', { class: 'owner-provider-option' },
    h('div', { class: 'owner-provider-option-heading' },
      h('strong', {}, text(provider.name, provider.id)),
      h('span', { class: 'owner-provider-id' }, text(provider.id))),
    details);
}

function providerChannelRecord(channel, onSave) {
  const options = Array.isArray(channel.options) ? channel.options : [];
  const selectId = `provider-default-${channel.id}`;
  const status = h('div', { class: 'owner-provider-save-status', role: 'status', 'aria-live': 'polite' });
  const select = h('select', {
    class: 'input input-wide',
    id: selectId,
    'aria-describedby': `${selectId}-hint`,
  }, ...options.map((option) => h('option', {
    value: option.id,
    selected: option.id === channel.selectedProviderId,
  }, text(option.name, option.id))));
  const save = h('button', {
    type: 'button',
    class: 'button button-secondary owner-provider-save',
    onclick: async () => {
      save.disabled = true;
      status.replaceChildren();
      status.textContent = 'Saving platform default…';
      try {
        await onSave(channel.id, select.value, status);
      } finally {
        save.disabled = false;
      }
    },
  }, 'Save default');
  return h('article', { class: 'owner-provider-channel', 'aria-labelledby': `${selectId}-title` },
    h('div', { class: 'owner-provider-channel-top' },
      h('div', {}, h('span', { class: 'owner-provider-channel-index' }, 'DEFAULT PROVIDER'),
        h('h3', { id: `${selectId}-title` }, text(channel.label, channel.id))),
      h('span', { class: 'owner-provider-scope-tag' }, 'Platform scope')),
    h('div', { class: 'owner-provider-controls' },
      h('div', { class: 'field' },
        h('label', { for: selectId }, `Default for ${text(channel.label, channel.id)}`),
        select,
        h('span', { class: 'hint', id: `${selectId}-hint` }, 'This reusable platform preference does not authorize an agency to contact anyone.')),
      save),
    status,
    options.length
      ? h('details', { class: 'owner-provider-disclosure' },
        h('summary', {}, `View ${options.length} provider options and status`),
        h('ul', { class: 'owner-provider-options', 'aria-label': `Provider readiness for ${text(channel.label, channel.id)}` },
          ...options.map(providerRecord)))
      : h('p', { class: 'owner-provider-empty' }, 'No provider options were reported for this channel.'));
}

export function contactCenterProviderSection() {
  const section = h('section', {
    class: 'owner-card owner-provider-settings',
    'aria-labelledby': 'owner-provider-title',
    'aria-busy': 'true',
  },
  h('div', { class: 'owner-section-heading owner-provider-heading' },
    h('div', {}, h('span', { class: 'owner-kicker' }, 'REUSABLE PLATFORM DEFAULTS'),
      h('h2', { id: 'owner-provider-title' }, 'Provider preferences'),
      h('p', { class: 'owner-section-copy' }, 'Set platform-wide provider preferences for each communication channel.')),
    h('span', { class: 'owner-count' }, 'OWNER ONLY')));
  const content = h('div', { class: 'owner-provider-content', role: 'region', 'aria-label': 'Provider preference settings' });

  async function loadProviders() {
    section.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('div', { class: 'owner-provider-loading', role: 'status', 'aria-live': 'polite' },
      h('span', { class: 'owner-skeleton owner-skeleton-wide', 'aria-hidden': 'true' }),
      h('span', { class: 'owner-skeleton', 'aria-hidden': 'true' }),
      h('span', { class: 'visually-hidden' }, 'Loading platform provider defaults…')));
    try {
      const report = await api('/api/platform/contact-center-providers');
      const channels = Array.isArray(report?.channels) ? report.channels : [];
      const readiness = h('div', { class: 'owner-provider-readiness', 'aria-label': 'Contact-center readiness' },
        h('div', { class: 'owner-provider-readiness-title' },
          h('span', { class: 'owner-provider-readiness-mark', 'aria-hidden': 'true' }, 'i'),
          h('div', {}, h('strong', {}, 'Service status'),
            h('p', {}, 'Saving a default does not connect a provider or enable messaging, calls or recording. Agency delivery approvals remain separate.'))),
        h('dl', { class: 'owner-provider-flags' },
          ...[
            ['Live delivery', report?.liveDeliveryEnabled],
            ['Live calling', report?.liveCallingEnabled],
            ['Recording', report?.recordingEnabled],
          ].map(([label, enabled]) => h('div', {},
            h('dt', {}, label),
            h('dd', {
              class: enabled === true ? 'is-enabled' : enabled === false ? 'is-disabled' : 'is-unreported',
            }, enabled === true ? 'Enabled' : enabled === false ? 'Disabled' : 'Not reported')))));
      const source = h('p', { class: 'owner-provider-source' },
        h('strong', {}, 'Connection status source: '),
        text(report?.connectionSource, 'Application connection status was not provided.'));
      const scope = h('p', { class: 'owner-provider-scope' },
        h('strong', {}, 'Scope: '),
        text(report?.scopeLabel, 'Scope not reported'));
      const coverageNote = h('p', { class: 'owner-provider-scope' },
        h('strong', {}, 'Coverage note: '),
        text(report?.coverageNote, 'Provider coverage was not verified.'));

      async function saveSelection(channel, providerId, status) {
        try {
          const result = await api('/api/platform/contact-center-providers', {
            method: 'PUT',
            body: { channel, providerId },
          });
          const selected = result?.selections?.[channel];
          if (typeof selected === 'string') {
            const optionsForChannel = [...content.querySelectorAll(`#provider-default-${CSS.escape(channel)} option`)];
            if (optionsForChannel.some((entry) => entry.value === selected)) {
              optionsForChannel.forEach((entry) => { entry.selected = entry.value === selected; });
            }
          }
          status.replaceChildren(notice('Platform default saved. No contact or call capability was enabled.', 'success'));
        } catch (error) {
          status.replaceChildren(notice(error.message || 'The platform default could not be saved.'));
        }
      }

      const technicalDetails = h('details', { class: 'owner-provider-technical' },
        h('summary', {}, 'Technical status definitions'),
        h('p', {}, 'A saved preference is not a live service. Connection labels describe this application only; they do not confirm a provider account or successful delivery.'),
        source, scope, coverageNote);
      content.replaceChildren(readiness, technicalDetails,
        channels.length
          ? h('div', { class: 'owner-provider-channel-list' },
            ...channels.map((channel) => providerChannelRecord(channel, saveSelection)))
          : h('div', { class: 'owner-provider-empty' },
            h('strong', {}, 'No channels are available'),
            h('span', {}, 'The platform did not return any provider preference channels.')));
    } catch (error) {
      content.replaceChildren(h('div', { class: 'owner-provider-error' },
        h('strong', {}, 'Provider preferences could not be loaded'),
        h('p', {}, error.message || 'Retry to request the current platform provider report.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadProviders }, 'Retry provider settings')));
    } finally {
      section.setAttribute('aria-busy', 'false');
    }
  }

  section.append(content);
  loadProviders();
  return section;
}
