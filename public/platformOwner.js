import { api, h, wireSignOut } from '/shared.js';
import { authorityRegistrySection } from './platform-owner/authorityRegistry.js';
import { dateTime, notice, text } from './platform-owner/ui.js';
import { contactCenterProviderSection } from './platform-owner/providerSettings.js';
import { ruleSourceRegistrySection } from './platform-owner/ruleSourceRegistry.js';
import { programReferenceCurrentnessSection, ruleCurrentnessSection } from './platform-owner/ruleCurrentness.js';
import { overviewSection } from './platform-owner/overview.js';
import { createOwnerTaskNavigation } from './platform-owner/viewNavigation.js';
import { ownerAccountsSection } from './platform-owner/ownerAccounts.js';
import { agencyRegistrySection } from './platform-owner/agencyRegistry.js';

const app = document.querySelector('#platform-owner-app');
const headerTools = document.querySelector('#owner-header-tools');
function setHeader({ signOut = false, signedInLabel = '' } = {}) {
  headerTools.replaceChildren();
  if (signedInLabel) headerTools.append(h('span', { class: 'owner-signed-in' }, signedInLabel));
  if (signOut) {
    const button = h('button', { type: 'button', class: 'banner-button', id: 'owner-sign-out' }, 'Sign out');
    headerTools.append(button);
    wireSignOut(button);
  }
}
function pageIntro(kicker, title, description) {
  return h('section', { class: 'owner-intro' },
    h('div', { class: 'owner-intro-copy' },
      h('span', { class: 'owner-kicker' }, kicker),
      h('h1', {}, title),
      h('p', {}, description)));
}

function showFatal(message) {
  app.replaceChildren(
    pageIntro('Platform operations', 'Console unavailable', 'The platform access check did not complete.'),
    notice(message),
    h('button', { type: 'button', class: 'button button-secondary owner-retry', onclick: () => load() }, 'Try again'),
  );
}

function renderSignedOut() {
  setHeader();
  app.replaceChildren(
    pageIntro('Platform administration', 'Platform owner access', 'Sign in to manage agencies, communication settings and policy sources.'),
    h('section', { class: 'owner-card owner-gate-card' },
      h('div', { class: 'owner-card-index' }, 'OWNER SIGN-IN'),
      h('div', { class: 'owner-card-content' },
        h('h2', {}, 'Use your owner account'),
        h('p', {}, 'Your platform owner account works across agencies. You do not need a separate agency staff invitation.'),
        h('a', { class: 'button owner-link-button', href: '/sign-in' }, 'Continue to sign in'))),
  );
}

function renderSetup() {
  setHeader({ signOut: true, signedInLabel: 'Signed in' });
  const code = h('input', {
    class: 'input input-wide',
    id: 'owner-setup-code',
    name: 'code',
    type: 'password',
    autocomplete: 'off',
    maxlength: '43',
    required: true,
    'aria-describedby': 'owner-code-hint owner-setup-status',
  });
  const status = h('div', { class: 'owner-form-status', id: 'owner-setup-status', role: 'status', 'aria-live': 'polite' });
  const submit = h('button', { class: 'button', type: 'submit' }, 'Claim platform owner');
  const form = h('form', { class: 'owner-form', novalidate: true, onsubmit: async (event) => {
    event.preventDefault();
    status.replaceChildren();
    if (!code.value || code.value.length > 43) {
      status.append(notice('Enter the private setup code to continue.'));
      code.focus();
      return;
    }
    submit.disabled = true;
    submit.textContent = 'Verifying code…';
    try {
      await api('/api/platform/claim-owner', { method: 'POST', body: { code: code.value } });
      code.value = '';
      status.append(notice('Platform owner claimed. Refreshing your access…', 'success'));
      window.location.reload();
    } catch (error) {
      code.value = '';
      status.append(notice(error.message || 'The setup code could not be verified. Try again.'));
      submit.disabled = false;
      submit.textContent = 'Claim platform owner';
      code.focus();
    }
  } },
    h('div', { class: 'field' },
      h('label', { for: 'owner-setup-code' }, 'Private setup code'),
      code,
      h('span', { class: 'hint', id: 'owner-code-hint' }, 'Enter the one-time code provided by the private setup command. It is never saved in this browser.')),
    h('div', { class: 'owner-form-actions' }, submit),
    status);

  app.replaceChildren(
    pageIntro('First-owner setup', 'Establish platform ownership', 'The first owner is claimed privately and explicitly. This page will never expose or generate a setup secret.'),
    h('section', { class: 'owner-setup-layout' },
      h('div', { class: 'owner-card owner-setup-card' },
        h('div', { class: 'owner-card-topline' }, h('span', {}, 'ONE-TIME INITIALIZATION'), h('span', {}, '01 / 01')),
        h('h2', {}, 'Claim the owner role'),
        h('p', { class: 'owner-card-description' }, 'Run the private setup command on the application host, then enter its code here while signed in with the identity that should own platform operations.'),
        h('div', { class: 'owner-command' },
          h('span', { class: 'owner-command-label' }, 'PRIVATE SHELL COMMAND'),
          h('code', {}, 'node scripts/platform-owner.js setup-owner')),
        form),
      h('aside', { class: 'owner-aside owner-aside-amber' },
        h('span', { class: 'owner-aside-mark', 'aria-hidden': 'true' }, '!'),
        h('h2', {}, 'Keep the code private'),
        h('p', {}, 'Do not paste the code into a URL, message, or shared terminal. The code is accepted only for initial owner setup and is cleared immediately after a successful claim.'))),
  );
  code.focus();
}

function renderDenied() {
  setHeader({ signOut: true, signedInLabel: 'Signed in' });
  app.replaceChildren(
    pageIntro('Restricted console', 'Platform owner access required', 'Your identity is signed in, but it does not hold the platform owner role.'),
    h('section', { class: 'owner-denied-card' },
      h('div', { class: 'owner-denied-marker', 'aria-hidden': 'true' }, '×'),
      h('div', {},
        h('h2', {}, 'No owner privileges granted'),
        h('p', {}, 'Agency administrator roles cannot grant, disable, or demote the platform owner. If you believe this is an error, contact the platform operator through your approved support channel.'),
        h('p', { class: 'owner-denied-footnote' }, 'This access check does not change your identity-provider sign-in.'))),
  );
}

function historyField(label, value, className = '') {
  return h('div', { class: 'owner-history-field' },
    h('span', { class: 'owner-history-label' }, label),
    h('span', { class: `owner-history-value ${className}`.trim() }, value));
}

function renderHistoryEvents(events) {
  const list = h('ol', { class: 'owner-history-list' });
  const labels = {
    'platform.setup_issued': 'Owner setup code issued',
    'platform.owner_established': 'Platform owner established',
    'platform.agency_context.selected': 'Agency selected for casework',
    'platform.agency_casework.request': 'Owner casework activity recorded',
    'platform.agency_access.started': 'Historical temporary access started',
    'platform.agency_access.ended': 'Historical temporary access ended',
    'platform.agency_access.request': 'Historical agency action recorded',
    'platform.rule_source.updated': 'Policy source reviewed',
    'platform.contact_provider.selected': 'Communication default updated',
    'platform.authority_register.imported': 'Legal authorities imported',
    'platform.recovery.restored': 'Platform backup restored',
    'platform.agency_registry.recorded': 'Agency identity recorded',
    'platform.agency_registry.retired': 'Agency identity retired',
    'platform.agency_registry.relationship_recorded': 'Agency program role recorded',
    'platform.agency_registry.relationship_retired': 'Agency program role retired',
    'platform.agency_registry.jurisdiction_recorded': 'Agency jurisdiction scope recorded',
    'platform.agency_registry.jurisdiction_retired': 'Agency jurisdiction scope retired',
    'platform.agency_registry.rule_attribution_recorded': 'Rule-source attribution recorded',
    'platform.agency_registry.rule_attribution_retired': 'Rule-source attribution retired',
    'platform.agency_registry.scope_unresolved': 'Unresolved agency scope recorded',
    'platform.agency_registry.scope_resolved': 'Unresolved agency scope resolved',
    'platform.agency_registry.service_updated': 'Local agency service updated',
  };
  events.slice(0, 50).forEach((event) => {
    const target = Number.isSafeInteger(event.caseId) ? ` · Case ${event.caseId}`
      : Number.isSafeInteger(event.documentId) ? ` · Document ${event.documentId}` : '';
    const time = h('time', { class: 'owner-history-value', datetime: typeof event.at === 'string' ? event.at : undefined }, dateTime(event.at));
    const timeField = h('div', { class: 'owner-history-field' },
      h('span', { class: 'owner-history-label' }, 'When'),
      time);
    list.append(h('li', { class: 'owner-history-entry' },
      historyField('Event', h('span', { title: text(event.event) }, labels[event.event] || text(event.event).replaceAll(/[._]/g, ' ')), 'owner-history-event'),
      timeField,
      historyField('Agency', text(event.agencyId, 'Platform')),
      historyField('Reason', text(event.reasonCode, 'Not required for this event').replaceAll('_', ' ')),
      historyField('Request', event.route ? `${text(event.method)} ${text(event.route)}${target}` : 'Not applicable', 'owner-history-route'),
      historyField('Status', event.status === undefined || event.status === null ? '—' : String(event.status))));
  });
  return list;
}

async function loadHistory(container, button) {
  container.setAttribute('aria-busy', 'true');
  container.replaceChildren(
    h('div', { class: 'owner-history-loading', role: 'status' },
      h('span', { class: 'owner-skeleton owner-skeleton-wide', 'aria-hidden': 'true' }),
      h('span', { class: 'owner-skeleton', 'aria-hidden': 'true' }),
      h('span', { class: 'owner-skeleton owner-skeleton-short', 'aria-hidden': 'true' }),
      h('span', { class: 'visually-hidden' }, 'Loading platform activity history…')),
  );
  button.disabled = true;
  try {
    const result = await api('/api/platform/history');
    const events = Array.isArray(result?.events) ? result.events : [];
    container.replaceChildren(events.length
      ? renderHistoryEvents(events)
      : h('div', { class: 'owner-history-empty' },
        h('strong', {}, 'No platform activity yet'),
        h('span', {}, 'Owner actions and agency selections will appear here when recorded.')));
    container.dataset.loadState = 'loaded';
  } catch (error) {
    container.replaceChildren(
      h('div', { class: 'owner-history-error' },
        h('strong', {}, 'History could not be loaded'),
        h('p', {}, error.message || 'Try again to load the latest platform activity.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => loadHistory(container, button) }, 'Retry history')),
    );
    container.dataset.loadState = 'error';
  } finally {
    container.setAttribute('aria-busy', 'false');
    button.disabled = false;
  }
}

function renderOwner(session) {
  setHeader({ signOut: true, signedInLabel: 'Platform owner' });
  const agencyActionStatus = h('div', { class: 'owner-form-status', id: 'owner-agency-status', role: 'status', 'aria-live': 'polite' });
  const currentAgency = session.selectedAgency;
  const contextAction = currentAgency ? h('button', {
    type: 'button',
    class: 'button button-secondary',
    id: 'owner-clear-agency-context',
    onclick: async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await api('/api/platform/agency-context', { method: 'DELETE' });
        window.location.reload();
      } catch (error) {
        agencyActionStatus.append(notice(error.message || 'Agency context could not be cleared.'));
        button.disabled = false;
      }
    },
  }, 'Clear current agency') : null;
  const currentAgencyPanel = h('section', { class: 'owner-card owner-current-context', 'aria-labelledby': 'owner-current-agency-title' },
    h('span', { class: 'owner-kicker' }, 'CURRENT AGENCY'),
    h('h2', { id: 'owner-current-agency-title' }, currentAgency ? text(currentAgency.displayName) : 'No agency selected'),
    h('p', { class: 'owner-section-copy' }, currentAgency
      ? 'Your platform-owner identity is using this agency as its casework context. It is not an agency staff account.'
      : 'An agency must have active services before platform-owner casework can be opened.'),
    contextAction,
    agencyActionStatus);

  const historyContainer = h('div', {
    class: 'owner-history',
    id: 'owner-history',
    'aria-live': 'polite',
    'aria-busy': 'true',
  });
  const historyButton = h('button', { type: 'button', class: 'button button-secondary', id: 'owner-refresh-history' }, 'Refresh history');
  historyButton.addEventListener('click', () => loadHistory(historyContainer, historyButton));

  const overviewView = h('section', {
    class: 'owner-task-view',
    id: 'owner-view-overview',
    'aria-label': 'Overview',
    'data-owner-view': 'overview',
  }, overviewSection());
  const agencyContextView = h('section', {
    class: 'owner-task-view owner-agencies-view',
    id: 'owner-view-agencies',
    'aria-labelledby': 'owner-agencies-view-title',
    'data-owner-view': 'agencies',
    hidden: true,
  },
    h('h2', { class: 'visually-hidden', id: 'owner-agencies-view-title' }, 'Agencies'),
    currentAgencyPanel,
    agencyRegistrySection());
  const communicationsView = h('section', {
    class: 'owner-task-view',
    id: 'owner-view-communications',
    'aria-label': 'Communications defaults',
    'data-owner-view': 'communications',
    hidden: true,
  }, contactCenterProviderSection());
  const sourcesView = h('section', {
    class: 'owner-task-view owner-source-view',
    id: 'owner-view-rules-sources',
    'aria-label': 'Rules and source evidence',
    'data-owner-view': 'rules-sources',
    hidden: true,
  }, ruleCurrentnessSection(), programReferenceCurrentnessSection(), ruleSourceRegistrySection(), authorityRegistrySection());
  const historyView = h('section', {
    class: 'owner-task-view',
    id: 'owner-view-access-history',
    'aria-label': 'Platform activity history',
    'data-owner-view': 'access-history',
    hidden: true,
  },
    h('section', { class: 'owner-card owner-history-card', 'aria-labelledby': 'owner-history-title' },
      h('div', { class: 'owner-section-heading owner-history-heading' },
        h('div', {}, h('span', { class: 'owner-kicker' }, 'ACCOUNTABILITY RECORD'), h('h2', { id: 'owner-history-title' }, 'Platform activity history'),
          h('p', { class: 'owner-section-copy' }, 'Review agency-context changes and owner activity. Case details and submitted content are not included.')),
        historyButton),
      historyContainer));

  const ownerAccountsView = session.isInitialPlatformOwner ? ownerAccountsSection() : null;
  const { navigation, syncOwnerTaskView } = createOwnerTaskNavigation(h, app, {
    canManageOwners: session.isInitialPlatformOwner === true,
  });
  app.replaceChildren(
    pageIntro('Platform owner', 'Platform administration', 'See whether the app is working, then manage agencies, communication defaults and policy sources.'),
    navigation,
    overviewView,
    agencyContextView,
    communicationsView,
    sourcesView,
    historyView,
    ownerAccountsView,
  );
  syncOwnerTaskView();

  loadHistory(historyContainer, historyButton);
}

async function load() {
  app.replaceChildren(h('section', { class: 'owner-loading', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'owner-loading-mark', 'aria-hidden': 'true' }),
    h('div', {}, h('strong', {}, 'Checking platform access'), h('p', {}, 'Loading platform administration…'))));
  setHeader();
  try {
    let session = await api('/api/platform/session');
    if (session?.staffAuthProvider === 'clerk') {
      try {
        const client = await import('/auth-build/staff-auth.js');
        await client.waitForStaffAuth();
      } catch {
        showFatal('Secure sign-in could not load. Refresh this page or open the app in a separate browser tab.');
        return;
      }
      session = await api('/api/platform/session');
    }
    if (!session.clerkSignedIn && !session.isPlatformOwner && !session.ownerSetupRequired) {
      renderSignedOut();
      return;
    }
    if (session.ownerSetupRequired && session.clerkSignedIn) {
      renderSetup();
      return;
    }
    if (!session.isPlatformOwner) {
      if (!session.clerkSignedIn) renderSignedOut();
      else renderDenied();
      return;
    }
    renderOwner(session);
  } catch (error) {
    showFatal(error.message || 'The platform session could not be loaded.');
  }
}

load();
