import { api, applyAgencyBranding, h, requireStaff, wireSignOut } from './shared.js';

const loading = document.getElementById('settings-loading');
const page = document.getElementById('settings-page');
const notice = document.getElementById('settings-notice');
const form = document.getElementById('provider-settings-form');
const referenceInput = document.getElementById('client-reference');
const enabledInput = document.getElementById('routing-enabled');
const routesRoot = document.getElementById('task-routes');
const overridesRoot = document.getElementById('client-overrides');
const overrideReferenceInput = document.getElementById('client-override-reference');
const profilesRoot = document.getElementById('provider-profiles');
const providerCatalog = document.getElementById('provider-catalog');
const providerSelect = document.getElementById('provider-id');
const profileFieldset = document.getElementById('profile-fieldset');
const revisionLabel = document.getElementById('settings-revision');
const saveButton = document.getElementById('save-settings');
const state = { settings: null, profiles: [], taskRoutes: {}, clientOverrides: [], clientReference: '', providers: [], tasks: {} };

function showNotice(kind, title, message, retry = null) {
  const children = [h('strong', {}, title), h('p', {}, message)];
  if (retry) children.push(h('button', { type: 'button', class: 'button button-secondary staff-retry', onclick: retry }, 'Try again'));
  notice.replaceChildren(h('div', { class: `message message-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, ...children));
  notice.focus();
}

function profileFor(id) {
  return state.profiles.find((profile) => profile.profileId === id);
}

function providerFor(id) {
  return state.providers.find((provider) => provider.id === id);
}

function hasConfiguredRoute() {
  return Object.values(state.taskRoutes).some(Boolean)
    || state.clientOverrides.some((entry) => Object.values(entry.taskRoutes).some(Boolean));
}

function renderCatalog() {
  providerSelect.replaceChildren(...state.providers.map((provider) => h('option', { value: provider.id }, provider.displayName)));
  profileFieldset.disabled = state.providers.length === 0;
  if (!state.providers.length) {
    providerCatalog.replaceChildren(
      h('strong', {}, 'No compatible model provider is available to this app yet.'),
      h('p', {}, 'A compatible provider adapter must be installed and configured in protected server settings by the system administrator. Never enter provider credentials on this agency settings page.'),
    );
    return;
  }
  providerCatalog.replaceChildren(
    h('strong', {}, `${state.providers.length} server-side provider${state.providers.length === 1 ? '' : 's'} available`),
    h('p', {}, 'Only server-side providers are selectable. Browser input cannot supply an endpoint or credential; model output is checked against the required schema.'),
  );
}

function renderProfiles() {
  if (!state.profiles.length) {
    profilesRoot.replaceChildren(h('p', { class: 'ai-empty' }, 'No provider profiles configured for this agency.'));
    return;
  }
  profilesRoot.replaceChildren(...state.profiles.map((profile) => {
    const provider = providerFor(profile.providerId);
    const enabledId = `profile-enabled-${profile.profileId}`;
    const card = h('article', { class: 'ai-provider-profile' },
      h('h4', {}, profile.profileId),
      h('p', {}, 'Provider: ', provider?.displayName ?? `Unavailable adapter (${profile.providerId})`),
      h('p', {}, 'Model: ', profile.modelId),
      h('label', { class: 'check', for: enabledId },
        h('input', {
          id: enabledId,
          type: 'checkbox',
          checked: profile.enabled,
          disabled: !provider,
          onchange: (event) => {
            profile.enabled = event.target.checked;
            render();
          },
        }),
        h('span', {}, `Profile enabled${!profile.adapterAvailable ? '; adapter unavailable' : ''}`)),
      h('button', {
        type: 'button',
        class: 'button button-secondary',
        'data-remove-profile': profile.profileId,
        onclick: () => {
          state.profiles = state.profiles.filter((item) => item.profileId !== profile.profileId);
          for (const taskId of Object.keys(state.taskRoutes)) {
            if (state.taskRoutes[taskId] === profile.profileId) state.taskRoutes[taskId] = null;
          }
          for (const entry of state.clientOverrides) {
            for (const taskId of Object.keys(entry.taskRoutes)) {
              if (entry.taskRoutes[taskId] === profile.profileId) entry.taskRoutes[taskId] = null;
            }
          }
          render();
        },
      }, `Remove ${profile.profileId}`));
    return card;
  }));
}

function renderRoutes() {
  const rows = Object.entries(state.tasks).map(([taskId, task]) => {
    const options = [h('option', { value: '' }, 'No provider assigned')];
    const usable = state.profiles.filter((profile) => {
      const provider = providerFor(profile.providerId);
      return provider?.connected && provider.tasks.includes(taskId);
    });
    for (const profile of usable) {
      options.push(h('option', { value: profile.profileId, selected: state.taskRoutes[taskId] === profile.profileId },
        `${profile.profileId} · ${providerFor(profile.providerId).displayName}`));
    }
    const currentProfile = profileFor(state.taskRoutes[taskId]);
    if (currentProfile && !usable.includes(currentProfile)) {
      options.push(h('option', { value: currentProfile.profileId, selected: true, disabled: true },
        `${currentProfile.profileId} · unavailable; remove or replace`));
    }
    const select = h('select', {
      class: 'input',
      id: `task-route-${taskId}`,
      name: taskId,
      onchange: (event) => {
        state.taskRoutes[taskId] = event.target.value || null;
        enabledInput.disabled = state.providers.length === 0 || !hasConfiguredRoute();
      },
    }, ...options);
    if (!state.providers.length) select.disabled = true;
    return h('div', { class: 'ai-task-route' },
      h('label', { for: select.id }, task.label),
      select,
      h('p', {}, `Required capabilities: ${task.capabilities.join(', ')}`));
  });
  routesRoot.replaceChildren(...rows);
}

function renderClientOverrides() {
  if (!state.clientOverrides.length) {
    overridesRoot.replaceChildren(h('p', { class: 'ai-empty' }, 'No client-specific routes configured.'));
    return;
  }
  const optionsForTask = (taskId, selected) => {
    const options = [h('option', { value: '', selected: !selected }, 'Use agency route')];
    const usableProfiles = state.profiles.filter((item) => providerFor(item.providerId)?.connected
      && providerFor(item.providerId).tasks.includes(taskId));
    for (const profile of usableProfiles) {
      options.push(h('option', { value: profile.profileId, selected: selected === profile.profileId },
        `${profile.profileId} · ${providerFor(profile.providerId).displayName}`));
    }
    const unavailable = profileFor(selected);
    if (unavailable && !usableProfiles.some((profile) => profile.profileId === selected)) {
      options.push(h('option', { value: selected, selected: true, disabled: true }, `${selected} · unavailable; remove or replace`));
    }
    return options;
  };
  overridesRoot.replaceChildren(...state.clientOverrides.map((entry, index) => {
    const routes = Object.entries(state.tasks).map(([taskId, task]) => {
      const id = `client-route-${index}-${taskId}`;
      const select = h('select', {
        class: 'input',
        id,
        onchange: (event) => {
          entry.taskRoutes[taskId] = event.target.value || null;
          enabledInput.disabled = state.providers.length === 0 || !hasConfiguredRoute();
        },
      }, ...optionsForTask(taskId, entry.taskRoutes[taskId]));
      return h('div', { class: 'field' }, h('label', { for: id }, task.label), select);
    });
    return h('article', { class: 'ai-client-override' },
      h('h4', {}, `Client or contract: ${entry.clientReference}`),
      h('div', { class: 'ai-client-override-routes' }, ...routes),
      h('div', { class: 'ai-client-override-actions' },
        h('button', {
          type: 'button',
          class: 'button button-secondary',
          onclick: () => {
            state.clientOverrides = state.clientOverrides.filter((item) => item !== entry);
            renderClientOverrides();
          },
        }, `Remove routes for ${entry.clientReference}`)));
  }));
}

function render() {
  referenceInput.value = state.clientReference;
  enabledInput.checked = state.settings.policy.enabled;
  enabledInput.disabled = state.providers.length === 0 || !hasConfiguredRoute();
  renderCatalog();
  renderProfiles();
  renderRoutes();
  renderClientOverrides();
  const timestamp = state.settings.updatedAt ? `Saved ${state.settings.updatedAt}` : 'Not saved yet';
  revisionLabel.textContent = `Configuration revision ${state.settings.revision}. ${timestamp}.`;
  if (state.settings.configurationError) {
    showNotice('warning', 'Provider configuration needs attention', state.settings.configurationError);
  } else if (notice.querySelector('.message-warning') && !notice.querySelector('.message-error')) {
    notice.replaceChildren();
  }
}

async function loadSettings() {
  try {
    const result = await api('/api/admin/ai-provider-settings');
    state.settings = result;
    state.providers = result.providers;
    state.tasks = result.tasks;
    state.profiles = result.policy.profiles;
    state.taskRoutes = { ...result.policy.taskRoutes };
    state.clientReference = result.policy.clientReference ?? '';
    state.clientOverrides = result.policy.clientOverrides.map((item) => ({
      clientReference: item.clientReference,
      taskRoutes: { ...item.taskRoutes },
    }));
    document.getElementById('execution-notice').textContent = result.notice;
    render();
  } catch (error) {
    showNotice('error', 'Could not load provider settings', error.message, loadSettings);
  }
}

referenceInput.addEventListener('input', () => { state.clientReference = referenceInput.value; });

document.getElementById('add-client-override').addEventListener('click', () => {
  const reference = overrideReferenceInput.value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(reference)
    || state.clientOverrides.some((item) => item.clientReference.toLowerCase() === reference)
    || state.clientOverrides.length >= 100) {
    showNotice('error', 'Check the client code', 'Enter a unique non-personal code using letters, numbers, dots, underscores, or hyphens.');
    overrideReferenceInput.focus();
    return;
  }
  state.clientOverrides.push({ clientReference: reference, taskRoutes: {} });
  overrideReferenceInput.value = '';
  renderClientOverrides();
  overridesRoot.querySelector('select')?.focus();
});

document.getElementById('add-profile').addEventListener('click', () => {
  const profileId = document.getElementById('profile-id').value.trim();
  const providerId = providerSelect.value;
  const modelId = document.getElementById('model-id').value.trim();
  if (!profileId || !providerId || !modelId || state.profiles.some((profile) => profile.profileId === profileId)) {
    showNotice('error', 'Check the provider profile', 'Enter a unique profile ID, choose an installed adapter, and enter a model ID.');
    return;
  }
  state.profiles.push({
    profileId,
    providerId,
    modelId,
    enabled: document.getElementById('profile-enabled').checked,
    adapterAvailable: true,
  });
  document.getElementById('profile-id').value = '';
  document.getElementById('model-id').value = '';
  document.getElementById('profile-enabled').checked = false;
  render();
  document.getElementById('profile-id').focus();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  saveButton.disabled = true;
  try {
    const result = await api('/api/admin/ai-provider-settings', {
      method: 'PUT',
      body: {
        revision: state.settings.revision,
        enabled: enabledInput.checked,
        clientReference: referenceInput.value,
        profiles: state.profiles.map(({ profileId, providerId, modelId, enabled }) => ({ profileId, providerId, modelId, enabled })),
        taskRoutes: state.taskRoutes,
        clientOverrides: state.clientOverrides
          .filter((entry) => Object.values(entry.taskRoutes).some(Boolean))
          .map((entry) => ({ clientReference: entry.clientReference, taskRoutes: Object.fromEntries(
            Object.entries(entry.taskRoutes).filter(([, profileId]) => profileId),
          ) })),
      },
    });
    state.settings = result;
    state.providers = result.providers;
    state.tasks = result.tasks;
    state.profiles = result.policy.profiles;
    state.taskRoutes = { ...result.policy.taskRoutes };
    state.clientReference = result.policy.clientReference ?? '';
    state.clientOverrides = result.policy.clientOverrides.map((item) => ({
      clientReference: item.clientReference,
      taskRoutes: { ...item.taskRoutes },
    }));
    render();
    showNotice('success', 'Agency settings saved', 'SNAP extraction runs only through an enabled server-side adapter after the applicant notice names the provider. Provider settings never change sign-in or eligibility rules.');
  } catch (error) {
    showNotice('error', 'Settings were not saved', error.message);
  } finally {
    saveButton.disabled = false;
  }
});

wireSignOut(document.getElementById('sign-out'));
const session = await requireStaff();
applyAgencyBranding(session, { pageLabel: 'Provider settings' });
document.getElementById('settings-actor').textContent = session.user.isOwner
  ? `${session.user.displayName} · Agency owner`
  : `${session.user.displayName} · Agency administrator`;
loading.hidden = true;
page.hidden = false;
if (session.user.role !== 'admin') {
  page.replaceChildren(
    h('section', { class: 'staff-role-block' },
      h('h1', {}, 'Administrator access required'),
      h('p', {}, 'Provider settings are controlled by this agency’s administrators. Your account and caseworker access remain unchanged.'),
      h('p', {}, h('a', { href: '/caseworker.html' }, 'Return to the Case Manager'))),
  );
} else {
  await loadSettings();
}
