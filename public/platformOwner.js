import { api, h, wireSignOut } from '/shared.js';

const app = document.querySelector('#platform-owner-app');
const headerTools = document.querySelector('#owner-header-tools');

function text(value, fallback = '—') {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function dateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function setHeader({ signOut = false, signedInLabel = '' } = {}) {
  headerTools.replaceChildren();
  if (signedInLabel) headerTools.append(h('span', { class: 'owner-signed-in' }, signedInLabel));
  if (signOut) {
    const button = h('button', { type: 'button', class: 'banner-button', id: 'owner-sign-out' }, 'Sign out');
    headerTools.append(button);
    wireSignOut(button);
  }
}

function notice(message, kind = 'error') {
  return h('div', {
    class: `owner-notice owner-notice-${kind}`,
    role: kind === 'error' ? 'alert' : 'status',
    'aria-live': kind === 'error' ? 'assertive' : 'polite',
    tabindex: '-1',
  }, message);
}

function pageIntro(kicker, title, description, number) {
  return h('section', { class: 'owner-intro' },
    h('div', { class: 'owner-intro-copy' },
      h('span', { class: 'owner-kicker' }, kicker),
      h('h1', {}, title),
      h('p', {}, description)),
    number ? h('div', { class: 'owner-index', 'aria-hidden': 'true' }, number) : null);
}

function showFatal(message) {
  app.replaceChildren(
    pageIntro('Platform operations', 'Console unavailable', 'The platform access check did not complete.', '—'),
    notice(message),
    h('button', { type: 'button', class: 'button button-secondary owner-retry', onclick: () => load() }, 'Try again'),
  );
}

function renderSignedOut() {
  setHeader();
  app.replaceChildren(
    pageIntro('Private operations', 'Platform owner access', 'This console is reserved for the designated platform owner. Sign in to continue.', '01'),
    h('section', { class: 'owner-card owner-gate-card' },
      h('div', { class: 'owner-card-index' }, 'IDENTITY FIRST'),
      h('div', { class: 'owner-card-content' },
        h('h2', {}, 'Sign in to the platform identity provider'),
        h('p', {}, 'Platform ownership is checked separately from agency staff access. A staff account is not required to establish or use the owner role.'),
        h('a', { class: 'button owner-link-button', href: '/sign-in' }, 'Continue to sign in')),
      h('div', { class: 'owner-card-aside', 'aria-hidden': 'true' }, '↗')),
  );
}

function renderSetup() {
  setHeader({ signOut: true, signedInLabel: 'Signed in with Clerk' });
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
    pageIntro('First-owner setup', 'Establish platform ownership', 'The first owner is claimed privately and explicitly. This page will never expose or generate a setup secret.', '01'),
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
    pageIntro('Restricted console', 'Platform owner access required', 'Your identity is signed in, but it does not hold the platform owner role.', '02'),
    h('section', { class: 'owner-denied-card' },
      h('div', { class: 'owner-denied-marker', 'aria-hidden': 'true' }, '×'),
      h('div', {},
        h('h2', {}, 'No owner privileges granted'),
        h('p', {}, 'Agency administrator roles cannot grant, disable, or demote the platform owner. If you believe this is an error, contact the platform operator through your approved support channel.'),
        h('p', { class: 'owner-denied-footnote' }, 'This access check does not change your identity-provider sign-in.'))),
  );
}

function agencyRecord(agency) {
  const configured = Boolean(agency.ownerConfigured);
  const id = text(agency.agencyId);
  return h('li', { class: 'owner-agency-row' },
    h('div', { class: 'owner-agency-name' },
      h('span', { class: 'owner-agency-display' }, text(agency.displayName, id)),
      h('span', { class: 'owner-agency-id' }, id)),
    h('span', { class: `owner-owner-state ${configured ? 'is-configured' : 'is-missing'}` },
      h('span', { class: 'owner-state-dot', 'aria-hidden': 'true' }),
      configured ? 'Agency owner configured' : 'No agency owner configured'));
}

function renderActiveAccess(active) {
  const agency = active.agencyId;
  return h('section', { class: 'owner-active-access', 'aria-labelledby': 'active-access-title' },
    h('div', { class: 'owner-active-indicator' }, h('span', { 'aria-hidden': 'true' }), 'AUDITED ACCESS ACTIVE'),
    h('div', { class: 'owner-active-body' },
      h('div', {},
        h('span', { class: 'owner-kicker' }, 'Current workspace'),
        h('h2', { id: 'active-access-title' }, text(agency, 'Agency workspace'))),
      h('dl', { class: 'owner-active-meta' },
        h('div', {}, h('dt', {}, 'Reason'), h('dd', {}, text(active.reasonCode))),
        h('div', {}, h('dt', {}, 'Expires'), h('dd', {}, dateTime(active.expiresAt)))),
      h('p', { class: 'owner-active-note' }, 'This temporary grant expires after 15 minutes. Application consent and program rules remain in force.')),
    h('div', { class: 'owner-active-actions' },
      h('a', { class: 'button', href: '/caseworker.html' }, 'Open agency workspace'),
      h('button', { class: 'button button-secondary', type: 'button', id: 'owner-exit-access' }, 'Exit audited access')),
  );
}

function historyField(label, value, className = '') {
  return h('div', { class: 'owner-history-field' },
    h('span', { class: 'owner-history-label' }, label),
    h('span', { class: `owner-history-value ${className}`.trim() }, value));
}

function renderHistoryEvents(events) {
  const list = h('ol', { class: 'owner-history-list' });
  events.slice(0, 50).forEach((event) => {
    const target = Number.isSafeInteger(event.caseId) ? ` · Case ${event.caseId}`
      : Number.isSafeInteger(event.documentId) ? ` · Document ${event.documentId}` : '';
    const time = h('time', { class: 'owner-history-value', datetime: typeof event.at === 'string' ? event.at : undefined }, dateTime(event.at));
    const timeField = h('div', { class: 'owner-history-field' },
      h('span', { class: 'owner-history-label' }, 'When'),
      time);
    list.append(h('li', { class: 'owner-history-entry' },
      historyField('Event', text(event.event), 'owner-history-event'),
      timeField,
      historyField('Agency', text(event.agencyId)),
      historyField('Reason', text(event.reasonCode)),
      historyField('Request', `${text(event.method)} ${text(event.route)}${target}`, 'owner-history-route'),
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
      h('span', { class: 'visually-hidden' }, 'Loading platform access history…')),
  );
  button.disabled = true;
  try {
    const result = await api('/api/platform/history');
    const events = Array.isArray(result?.events) ? result.events : [];
    container.replaceChildren(events.length
      ? renderHistoryEvents(events)
      : h('div', { class: 'owner-history-empty' },
        h('strong', {}, 'No platform access events yet'),
        h('span', {}, 'Owner access and workspace entry events will appear here when recorded.')));
    container.dataset.loadState = 'loaded';
  } catch (error) {
    container.replaceChildren(
      h('div', { class: 'owner-history-error' },
        h('strong', {}, 'History could not be loaded'),
        h('p', {}, error.message || 'Try again to request the latest platform access record.'),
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
  const agencies = Array.isArray(session.agencies) ? session.agencies : [];
  const reasons = Array.isArray(session.reasons) ? session.reasons : [];

  const agencyList = h('ul', { class: 'owner-agency-list', 'aria-label': 'Agencies and owner status' });
  if (agencies.length) agencies.forEach((agency) => agencyList.append(agencyRecord(agency)));
  else agencyList.append(h('li', { class: 'owner-empty-agencies' },
    h('strong', {}, 'No agency workspaces are available'),
    h('span', {}, 'There are currently no agencies to enter.')));

  const agencySelect = h('select', {
    class: 'input input-wide',
    id: 'owner-agency',
    name: 'agencyId',
    required: true,
    'aria-describedby': 'owner-agency-hint',
  },
  h('option', { value: '' }, 'Choose an agency'),
  ...agencies.map((agency) => h('option', { value: text(agency.agencyId, '') }, `${text(agency.displayName, text(agency.agencyId))} · ${text(agency.agencyId)}`)));
  const reasonSelect = h('select', {
    class: 'input input-wide',
    id: 'owner-reason',
    name: 'reasonCode',
    required: true,
    'aria-describedby': 'owner-reason-hint',
  },
  h('option', { value: '' }, 'Choose a reason'),
  ...reasons.map((reason) => h('option', { value: text(reason.value, '') }, text(reason.label, text(reason.value)))));
  const accessStatus = h('div', { class: 'owner-form-status', id: 'owner-access-status', role: 'status', 'aria-live': 'polite' });
  const enterButton = h('button', { type: 'submit', class: 'button', disabled: !agencies.length || !reasons.length }, 'Enter with audited access');
  const accessForm = h('form', { class: 'owner-form', onsubmit: async (event) => {
    event.preventDefault();
    accessStatus.replaceChildren();
    if (!agencySelect.value || !reasonSelect.value) {
      accessStatus.append(notice('Choose an agency and a reason before entering.'));
      (!agencySelect.value ? agencySelect : reasonSelect).focus();
      return;
    }
    enterButton.disabled = true;
    enterButton.textContent = 'Requesting access…';
    try {
      const result = await api('/api/platform/access', {
        method: 'POST',
        body: { agencyId: agencySelect.value, reasonCode: reasonSelect.value },
      });
      if (result?.workspaceUrl) window.location.assign(result.workspaceUrl);
      else {
        accessStatus.append(notice('Access was granted, but the workspace destination was not returned. Refresh and review active access.'));
        await load();
      }
    } catch (error) {
      accessStatus.append(notice(error.message || 'Audited workspace access could not be started.'));
      enterButton.disabled = false;
      enterButton.textContent = 'Enter with audited access';
    }
  } },
    h('div', { class: 'field' },
      h('label', { for: 'owner-agency' }, 'Agency workspace'),
      agencySelect,
      h('span', { class: 'hint', id: 'owner-agency-hint' }, 'Agency records remain isolated. Agency administrators cannot change platform ownership.')),
    h('div', { class: 'field' },
      h('label', { for: 'owner-reason' }, 'Reason for access'),
      reasonSelect,
      h('span', { class: 'hint', id: 'owner-reason-hint' }, 'Select the operational reason that will be recorded with this access.')),
    h('div', { class: 'owner-form-actions' }, enterButton),
    accessStatus);

  const historyContainer = h('div', {
    class: 'owner-history',
    id: 'owner-history',
    'aria-live': 'polite',
    'aria-busy': 'true',
  });
  const historyButton = h('button', { type: 'button', class: 'button button-secondary', id: 'owner-refresh-history' }, 'Refresh history');
  historyButton.addEventListener('click', () => loadHistory(historyContainer, historyButton));

  const consoleContent = [
    pageIntro('Owner console', 'Access with a reason.', 'Govern each agency workspace through visible, time-limited access. Every entry is accountable; no invisible superuser bypass.', '03'),
    h('div', { class: 'owner-console-grid' },
      h('section', { class: 'owner-card owner-agencies-card', 'aria-labelledby': 'owner-agencies-title' },
        h('div', { class: 'owner-section-heading' },
          h('div', {}, h('span', { class: 'owner-kicker' }, 'ISOLATED WORKSPACES'), h('h2', { id: 'owner-agencies-title' }, 'Agency directory')),
          h('span', { class: 'owner-count' }, `${agencies.length} ${agencies.length === 1 ? 'agency' : 'agencies'}`)),
        h('p', { class: 'owner-section-copy' }, 'See whether each agency has its own owner before starting an audited access session.'),
        agencyList),
      h('section', { class: 'owner-card owner-access-card', 'aria-labelledby': 'owner-access-title' },
        h('div', { class: 'owner-section-heading' },
          h('div', {}, h('span', { class: 'owner-kicker' }, 'TEMPORARY GRANT'), h('h2', { id: 'owner-access-title' }, 'Enter a workspace')),
          h('span', { class: 'owner-duration' }, '15 MIN')),
        h('p', { class: 'owner-section-copy' }, 'Full agency administrator capabilities are available during audited access, while application consent and eligibility rules continue to apply.'),
        h('div', { class: 'owner-rule-note' },
          h('strong', {}, 'Explicit, temporary administrator access'),
          h('span', {}, 'This does not change any existing staff account or grant permanent agency access. The grant expires in 15 minutes.')),
        accessForm)),
    session.activeAccess ? renderActiveAccess(session.activeAccess) : null,
    h('section', { class: 'owner-card owner-history-card', 'aria-labelledby': 'owner-history-title' },
      h('div', { class: 'owner-section-heading owner-history-heading' },
        h('div', {}, h('span', { class: 'owner-kicker' }, 'ACCOUNTABILITY RECORD'), h('h2', { id: 'owner-history-title' }, 'Platform access history'),
          h('p', { class: 'owner-section-copy' }, 'Latest 50 events. Review the agency, reason, request route, and response status for each record.')),
        historyButton),
      historyContainer),
  ];
  app.replaceChildren(...consoleContent.filter(Boolean));

  if (session.activeAccess) {
    const exitButton = document.querySelector('#owner-exit-access');
    exitButton.addEventListener('click', async () => {
      exitButton.disabled = true;
      exitButton.textContent = 'Ending access…';
      try {
        await api('/api/platform/exit', { method: 'POST', body: {} });
        window.location.reload();
      } catch (error) {
        exitButton.disabled = false;
        exitButton.textContent = 'Exit audited access';
        const activePanel = document.querySelector('.owner-active-access');
        activePanel.prepend(notice(error.message || 'Audited access could not be ended. Try again.'));
      }
    });
  }
  loadHistory(historyContainer, historyButton);
}

async function load() {
  app.replaceChildren(h('section', { class: 'owner-loading', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'owner-loading-mark', 'aria-hidden': 'true' }),
    h('div', {}, h('strong', {}, 'Checking platform access'), h('p', {}, 'Loading the accountable workspace console…'))));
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
