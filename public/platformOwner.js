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

const SOURCE_REVIEW_LABELS = {
  unreviewed: 'Not reviewed',
  primary_source_checked: 'Primary source checked',
  candidate_only: 'Candidate only',
  do_not_use: 'Do not use',
};
const SOURCE_TRANSFER_LABELS = {
  not_started: 'Not started',
  selected: 'Selected for transfer',
  ported: 'Ported',
  deferred: 'Deferred',
};
const AUTHORITY_PACKAGE_LEVEL_LABELS = {
  federal_baseline: 'Federal program baseline',
  federal_state_varies: 'Federal authority, state variation',
  jurisdiction_overlay: 'Jurisdiction option overlay',
  jurisdiction_specific: 'Jurisdiction-specific rule',
  unmapped: 'Needs package mapping',
};

function labelledField(label, control, hint, id) {
  return h('div', { class: 'field owner-source-field' },
    h('label', { for: id }, label),
    control,
    hint ? h('span', { class: 'hint' }, hint) : null);
}

async function loadRuleSourceHistory(container, button, sourceId) {
  button.disabled = true;
  container.setAttribute('aria-busy', 'true');
  container.replaceChildren(h('p', { role: 'status' }, 'Loading source audit history…'));
  try {
    const result = await api(`/api/platform/rule-sources/${sourceId}/history`);
    const events = Array.isArray(result?.events) ? result.events : [];
    container.replaceChildren(events.length
      ? h('ol', { class: 'owner-source-history' }, ...events.map((event) => h('li', {},
        h('time', { datetime: event.at }, dateTime(event.at)),
        h('span', {}, `${text(SOURCE_REVIEW_LABELS[event.previousReviewStatus], event.previousReviewStatus)} → ${text(SOURCE_REVIEW_LABELS[event.reviewStatus], event.reviewStatus)}`),
        h('span', {}, `${text(SOURCE_TRANSFER_LABELS[event.previousTransferStatus], event.previousTransferStatus)} → ${text(SOURCE_TRANSFER_LABELS[event.transferStatus], event.transferStatus)}`),
        h('p', {}, text(event.reason)))))
      : h('p', {}, 'No changes have been recorded for this source.'));
  } catch (error) {
    container.replaceChildren(notice(error.message || 'Source history could not be loaded.'));
  } finally {
    button.disabled = false;
    container.setAttribute('aria-busy', 'false');
  }
}

function sourceRecord(source, onSaved) {
  const details = h('details', { class: 'owner-source-details' });
  const summary = h('summary', { class: 'owner-source-summary' },
    h('span', { class: 'owner-source-title' }, text(source.title)),
    h('span', { class: 'owner-source-badges' },
      h('span', { class: 'owner-source-badge' }, text(SOURCE_REVIEW_LABELS[source.sourceReviewStatus], source.sourceReviewStatus)),
      h('span', { class: 'owner-source-badge owner-source-badge-muted' }, text(SOURCE_TRANSFER_LABELS[source.transferStatus], source.transferStatus))));
  const sourceLinks = source.paths.length
    ? h('ul', { class: 'owner-source-paths' }, ...source.paths.map((entry) => h('li', {},
      entry.url
        ? h('a', { href: entry.url, target: '_blank', rel: 'noopener noreferrer' }, entry.path)
        : h('code', {}, entry.path))))
    : h('p', { class: 'owner-source-copy' }, 'No matching code paths were found in this repository snapshot.');
  const sourceUrl = h('input', {
    class: 'input input-wide',
    id: `source-url-${source.id}`,
    name: 'primarySourceUrl',
    type: 'url',
    maxlength: '2048',
    value: source.primarySourceUrl,
    autocomplete: 'url',
  });
  const citation = h('textarea', {
    class: 'input input-wide owner-source-textarea',
    id: `source-citation-${source.id}`,
    name: 'citation',
    maxlength: '1200',
  });
  citation.value = source.citation;
  const reviewNote = h('textarea', {
    class: 'input input-wide owner-source-textarea',
    id: `source-note-${source.id}`,
    name: 'reviewNote',
    maxlength: '1000',
  });
  reviewNote.value = source.reviewNote;
  const transferReference = h('input', {
    class: 'input input-wide',
    id: `source-transfer-${source.id}`,
    name: 'transferReference',
    type: 'text',
    maxlength: '500',
    value: source.transferReference,
  });
  const reviewSelect = h('select', { class: 'input input-wide', id: `source-review-${source.id}`, name: 'sourceReviewStatus' },
    ...(source.sourceReviewStatus === 'do_not_use'
      ? [h('option', { value: 'do_not_use', selected: true, disabled: true }, 'Do not use — existing state; chat approval required')]
      : []),
    ...Object.entries(SOURCE_REVIEW_LABELS).filter(([value]) => value !== 'do_not_use').map(([value, label]) => h('option', {
      value,
      selected: value === source.sourceReviewStatus,
    }, label)));
  const transferSelect = h('select', { class: 'input input-wide', id: `source-transfer-status-${source.id}`, name: 'transferStatus' },
    ...Object.entries(SOURCE_TRANSFER_LABELS).map(([value, label]) => h('option', {
      value,
      selected: value === source.transferStatus,
    }, label)));
  const reason = h('textarea', {
    class: 'input input-wide owner-source-textarea',
    id: `source-reason-${source.id}`,
    name: 'reason',
    minlength: '10',
    maxlength: '500',
    required: true,
  });
  const status = h('div', { class: 'owner-form-status', role: 'status', 'aria-live': 'polite' });
  const save = h('button', { class: 'button', type: 'submit' }, 'Save audited review');
  const form = h('form', { class: 'owner-source-form', onsubmit: async (event) => {
    event.preventDefault();
    status.replaceChildren();
    if (reason.value.trim().length < 10) {
      status.append(notice('Give a short reason for the registry change.'));
      reason.focus();
      return;
    }
    save.disabled = true;
    save.textContent = 'Saving review…';
    try {
      await api(`/api/platform/rule-sources/${source.id}`, {
        method: 'POST',
        body: {
          sourceReviewStatus: reviewSelect.value,
          transferStatus: transferSelect.value,
          primarySourceUrl: sourceUrl.value,
          citation: citation.value,
          reviewNote: reviewNote.value,
          transferReference: transferReference.value,
          reason: reason.value,
        },
      });
      status.append(notice('The source record was saved to the platform audit trail.', 'success'));
      reason.value = '';
      await onSaved();
    } catch (error) {
      status.append(notice(error.message || 'The source record could not be saved.'));
    } finally {
      save.disabled = false;
      save.textContent = 'Save audited review';
    }
  } },
    h('div', { class: 'owner-source-fields' },
      labelledField('Source review', reviewSelect, 'A checked citation is not a legal approval or active rule. Rejection requires owner approval through the chat popup.', reviewSelect.id),
      labelledField(source.sourceKind === 'google_drive' ? 'Artifact integration status' : 'Code transfer status', transferSelect,
        source.sourceKind === 'google_drive'
          ? 'Use “Ported” only after content or a structured record is integrated into this application.'
          : 'Use “Ported” only after code exists in this application.',
        transferSelect.id),
      labelledField('Official primary-source URL', sourceUrl,
        'Use the government or other controlling source, not an internal Drive copy. HTTPS only; this registry does not fetch it.',
        sourceUrl.id),
      labelledField('Specific citation', citation, 'Identify the document, section, page, or authoritative source detail.', citation.id),
      labelledField('Review note', reviewNote, 'Record limits, mismatches, uncertainty, or why a source is not authoritative.', reviewNote.id),
      labelledField('Transfer evidence', transferReference, 'Required when marking code as ported; use a destination path or link.', transferReference.id),
      labelledField('Reason for this update', reason, 'Do not enter applicant, household, medical, or case data.', reason.id)),
    h('div', { class: 'owner-form-actions' }, save),
    status);
  const auditContainer = h('div', { class: 'owner-source-audit', 'aria-live': 'polite' });
  const auditButton = h('button', { type: 'button', class: 'button button-secondary' }, 'View change history');
  auditButton.addEventListener('click', () => loadRuleSourceHistory(auditContainer, auditButton, source.id));
  details.append(summary,
    h('div', { class: 'owner-source-body' },
      h('dl', { class: 'owner-source-meta' },
        h('div', {}, h('dt', {}, source.sourceKind === 'google_drive' ? 'Source collection' : 'Repository'), h('dd', {}, source.repositoryUrl
          ? h('a', { href: source.repositoryUrl, target: '_blank', rel: 'noopener noreferrer' }, source.repository)
          : source.sourceKind === 'google_drive' ? 'Google Drive · linked artifact' : `${source.repository} · current workspace`)),
        h('div', {}, h('dt', {}, source.sourceKind === 'google_drive' ? 'Drive file modified' : 'Pinned commit'), h('dd', {}, h('code', {}, source.sourceKind === 'google_drive'
          ? dateTime(source.paths[0]?.modifiedAt || source.commit)
          : source.commit))),
        h('div', {}, h('dt', {}, 'Program scope'), h('dd', {}, source.programs.length ? source.programs.join(', ') : 'None identified')),
        h('div', {}, h('dt', {}, 'Jurisdiction scope'), h('dd', {}, text(source.jurisdictionScope))),
        h('div', {}, h('dt', {}, 'Category'), h('dd', {}, text(source.category))),
        h('div', {}, h('dt', {}, source.sourceKind === 'google_drive' ? 'File type' : 'Inventory snapshot'), h('dd', {}, text(source.sourceKind === 'google_drive'
          ? source.paths[0]?.mimeType
          : source.snapshotDate))),
        h('div', {}, h('dt', {}, 'Record state'), h('dd', {}, source.current ? 'Current snapshot' : 'Older snapshot'))),
      h('p', { class: 'owner-source-copy' }, text(source.notes)),
      h('h4', {}, source.sourceKind === 'google_drive' ? 'Linked Drive artifact' : 'Source paths'),
      sourceLinks,
      form,
      h('div', { class: 'owner-source-history-heading' }, auditButton),
      auditContainer));
  return details;
}

function ruleSourceRegistrySection() {
  let filters = { search: '', repository: '', category: '', program: '', sourceReviewStatus: '', transferStatus: '' };
  let offset = 0;
  let currentLimit = 40;
  const content = h('div', { class: 'owner-source-results', 'aria-live': 'polite', 'aria-busy': 'true' });
  const search = h('input', { class: 'input input-wide', id: 'source-search', type: 'search', maxlength: '200', placeholder: 'Search source titles, paths, programs' });
  const repository = h('select', { class: 'input input-wide', id: 'source-repository' }, h('option', { value: '' }, 'All repositories'));
  const category = h('select', { class: 'input input-wide', id: 'source-category' }, h('option', { value: '' }, 'All categories'));
  const program = h('select', { class: 'input input-wide', id: 'source-program' }, h('option', { value: '' }, 'All programs'));
  const sourceReviewStatus = h('select', { class: 'input input-wide', id: 'source-review-filter' },
    h('option', { value: '' }, 'All review statuses'),
    ...Object.entries(SOURCE_REVIEW_LABELS).map(([value, label]) => h('option', { value }, label)));
  const transferStatus = h('select', { class: 'input input-wide', id: 'source-transfer-filter' },
    h('option', { value: '' }, 'All transfer statuses'),
    ...Object.entries(SOURCE_TRANSFER_LABELS).map(([value, label]) => h('option', { value }, label)));
  const status = h('p', { class: 'owner-source-count', role: 'status', 'aria-live': 'polite' });
  const previous = h('button', { type: 'button', class: 'button button-secondary' }, 'Previous');
  const next = h('button', { type: 'button', class: 'button button-secondary' }, 'Next');
  const pagination = h('div', { class: 'owner-source-pagination' }, previous, next);

  async function loadSources() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading provenance records…'));
    try {
      const params = new URLSearchParams();
      Object.entries({ ...filters, limit: currentLimit, offset }).forEach(([key, value]) => {
        if (value !== '' && value !== undefined) params.set(key, String(value));
      });
      const result = await api(`/api/platform/rule-sources?${params.toString()}`);
      const sources = Array.isArray(result?.sources) ? result.sources : [];
      const categories = Array.isArray(result?.categories)
        ? result.categories
        : [...new Set(sources.map((entry) => entry.category))].sort();
      const programs = Array.isArray(result?.programs)
        ? result.programs
        : [...new Set(sources.flatMap((entry) => entry.programs))].sort();
      const repositories = Array.isArray(result?.repositories) ? result.repositories : [];
      const setOptions = (select, values, label, currentValue) => {
        select.replaceChildren(h('option', { value: '' }, label),
          ...values.map((value) => h('option', { value, selected: value === currentValue }, value)));
      };
      setOptions(repository, repositories.map((entry) => entry.name), 'All source collections', filters.repository);
      setOptions(category, categories, 'All categories', filters.category);
      setOptions(program, programs, 'All programs', filters.program);
      const from = result.total ? result.offset + 1 : 0;
      const to = Math.min(result.total, result.offset + result.limit);
      status.textContent = `${from}–${to} of ${result.total} source records · ${repositories.length} source collections indexed`;
      previous.disabled = result.offset <= 0;
      next.disabled = result.offset + result.limit >= result.total;
      content.replaceChildren(sources.length
        ? h('div', { class: 'owner-source-list' }, ...sources.map((source) => sourceRecord(source, loadSources)))
        : h('div', { class: 'owner-source-empty' }, h('strong', {}, 'No matching source records'), h('span', {}, 'Change the filters or search terms to see other repository artifacts.')));
    } catch (error) {
      content.replaceChildren(h('div', { class: 'owner-history-error' },
        h('strong', {}, 'Source registry could not be loaded'),
        h('p', {}, error.message || 'Retry to load the repository provenance records.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadSources }, 'Retry registry')));
      status.textContent = 'Source registry unavailable';
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  const filterForm = h('form', { class: 'owner-source-filter-form', onsubmit: (event) => {
    event.preventDefault();
    filters = {
      search: search.value.trim(),
      repository: repository.value,
      category: category.value,
      program: program.value,
      sourceReviewStatus: sourceReviewStatus.value,
      transferStatus: transferStatus.value,
    };
    offset = 0;
    loadSources();
  } },
    labelledField('Search', search, null, search.id),
    labelledField('Repository', repository, null, repository.id),
    labelledField('Category', category, null, category.id),
    labelledField('Program', program, null, program.id),
    labelledField('Source review', sourceReviewStatus, null, sourceReviewStatus.id),
    labelledField('Code transfer', transferStatus, null, transferStatus.id),
    h('div', { class: 'owner-form-actions' }, h('button', { type: 'submit', class: 'button' }, 'Apply filters')));
  previous.addEventListener('click', () => { offset = Math.max(0, offset - currentLimit); loadSources(); });
  next.addEventListener('click', () => { offset += currentLimit; loadSources(); });
  const section = h('section', { class: 'owner-card owner-source-registry', 'aria-labelledby': 'owner-source-title' },
    h('div', { class: 'owner-section-heading owner-source-heading' },
      h('div', {}, h('span', { class: 'owner-kicker' }, 'CODE AND POLICY PROVENANCE'),
        h('h2', { id: 'owner-source-title' }, 'Rules and provenance registry'),
        h('p', { class: 'owner-section-copy' }, 'Compare repository implementations with existing Drive authority, jurisdiction, axiom, and evidence registers without merging away differences.')),
      h('span', { class: 'owner-count' }, 'OWNER ONLY')),
    h('div', { class: 'owner-rule-note owner-source-warning' },
      h('strong', {}, 'Inventory only — no policy is activated'),
      h('span', {}, 'Drive links are inventory references, not imported legal authority. A checked citation is not legal approval. This catalog does not execute candidate rules or read agency case data. Verify current primary sources and test each transfer separately.')),
    filterForm,
    status,
    content,
    pagination);
  loadSources();
  return section;
}

function authorityRecord(record) {
  const details = h('details', { class: 'owner-source-details owner-authority-record' });
  const placement = record.packagePlacement || {};
  const packagePaths = Array.isArray(placement.packages)
    ? placement.packages.map((entry) => entry.id).join(' · ')
    : '';
  details.append(h('summary', { class: 'owner-source-summary' },
    h('span', { class: 'owner-source-title' }, text(record.citation, 'Citation not provided')),
    h('span', { class: 'owner-source-badges' },
      h('span', { class: 'owner-source-badge' }, text(record.program)),
      h('span', { class: 'owner-source-badge owner-source-badge-muted' }, text(record.jurisdiction)),
      h('span', { class: 'owner-source-badge owner-source-badge-muted' }, text(record.verificationGrade)))));

  const fields = [
    ['Topic', record.topic],
    ['Recorded status', record.status],
    ['Original verification note', record.verificationTier],
    ['Baseline relationship', record.baselineRelationship],
    ['Candidate package layer', AUTHORITY_PACKAGE_LEVEL_LABELS[placement.level] || 'Needs package mapping'],
    ['Candidate program packages', packagePaths || 'Not assigned'],
    ['Candidate federal parent packages', Array.isArray(placement.inheritsFrom) && placement.inheritsFrom.length
      ? placement.inheritsFrom.join(' · ')
      : 'No parent inferred'],
    ['Package mapping state', placement.mappingStatus || 'needs_mapping'],
    ['Package map version', placement.version || 'Unavailable'],
    ['URL verification note', record.urlVerificationNote],
    ['Source file row', String(record.sourceRow)],
    ['Source file modified', dateTime(record.sourceModifiedAt)],
    ['Source SHA-256', record.sourceSha256],
    ['Record SHA-256', record.sourceRecordHash],
  ];
  const primarySource = record.safePrimarySourceUrl
    ? h('a', {
      href: record.safePrimarySourceUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
    }, record.safePrimarySourceUrl)
    : h('span', {}, text(record.primarySourceUrl, 'No source URL recorded'),
      record.primarySourceUrl ? ' · not linked because it is not a safe HTTPS URL' : '');
  details.append(h('div', { class: 'owner-source-body' },
    h('dl', { class: 'owner-source-meta' }, ...fields.map(([label, value]) => h('div', {},
      h('dt', {}, label),
      h('dd', {}, text(value))))),
    h('p', { class: 'owner-authority-package-note' },
      text(placement.note, 'Candidate package placement only; no rules are activated.'),
      ' Every package link remains non-executable and leaves the original source row unchanged.'),
    h('div', { class: 'owner-authority-notes' },
      h('h4', {}, 'Existing evidence and notes'),
      h('p', {}, text(record.notes, 'No notes in this row.')),
      h('h4', {}, 'Primary source URL'),
      h('p', { class: 'owner-authority-url' }, primarySource)),
    h('p', { class: 'owner-authority-lineage' }, `Imported from ${record.sourceFileName}, row ${record.sourceRow}. Original source fields and verification status are preserved.`)));
  return details;
}

function authorityRegistrySection() {
  let filters = { search: '', program: '', jurisdiction: '', verificationTier: '', packageLevel: '' };
  let offset = 0;
  const limit = 20;
  const content = h('div', { class: 'owner-source-results', 'aria-live': 'polite', 'aria-busy': 'true' });
  const search = h('input', {
    class: 'input input-wide',
    id: 'authority-search',
    type: 'search',
    maxlength: '200',
    placeholder: 'Search citations, topics, and evidence notes',
  });
  const program = h('select', { class: 'input input-wide', id: 'authority-program' }, h('option', { value: '' }, 'All programs'));
  const jurisdiction = h('select', { class: 'input input-wide', id: 'authority-jurisdiction' }, h('option', { value: '' }, 'All jurisdictions'));
  const verificationTier = h('select', { class: 'input input-wide', id: 'authority-tier' },
    h('option', { value: '' }, 'All verification tiers'));
  const packageLevel = h('select', { class: 'input input-wide', id: 'authority-package-layer' },
    h('option', { value: '' }, 'All package layers'));
  const status = h('p', { class: 'owner-source-count', role: 'status', 'aria-live': 'polite' });
  const sourceMetadata = h('p', { class: 'owner-authority-source', role: 'status' }, 'Loading source snapshot details…');
  const previous = h('button', { type: 'button', class: 'button button-secondary' }, 'Previous');
  const next = h('button', { type: 'button', class: 'button button-secondary' }, 'Next');
  const pagination = h('div', { class: 'owner-source-pagination' }, previous, next);

  async function loadRecords() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading authority records…'));
    try {
      const params = new URLSearchParams();
      Object.entries({ ...filters, limit, offset }).forEach(([key, value]) => {
        if (value !== '' && value !== undefined) params.set(key, String(value));
      });
      const result = await api(`/api/platform/authority-records?${params.toString()}`);
      const records = Array.isArray(result?.records) ? result.records : [];
      const source = result?.source || {};
      const sourceNodes = [
        h('span', {}, `Source file: ${text(source.fileName)} · modified ${dateTime(source.modifiedAt)} · SHA-256 `),
        h('code', {}, text(source.sha256)),
      ];
      if (source.url) sourceNodes.push(h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open original Drive file'));
      sourceMetadata.replaceChildren(...sourceNodes);
      const setOptions = (select, values, label, currentValue) => {
        select.replaceChildren(h('option', { value: '' }, label),
          ...values.map((value) => h('option', { value, selected: value === currentValue }, value)));
      };
      setOptions(program, result.programs || [], 'All programs', filters.program);
      setOptions(jurisdiction, result.jurisdictions || [], 'All jurisdictions', filters.jurisdiction);
      setOptions(verificationTier, result.verificationGrades || [], 'All verification tiers', filters.verificationTier);
      packageLevel.replaceChildren(
        h('option', { value: '' }, 'All package layers'),
        ...(result.packageLevels || []).map((value) => h('option', {
          value,
          selected: value === filters.packageLevel,
        }, AUTHORITY_PACKAGE_LEVEL_LABELS[value] || value)),
      );
      const from = result.total ? result.offset + 1 : 0;
      const to = Math.min(result.total, result.offset + result.limit);
      const counts = result.verificationCounts || {};
      status.textContent = `${from}–${to} of ${result.total} matching authority rows · ${result.totalRecords} imported · A ${counts['TIER-A'] || 0} · B ${counts['TIER-B'] || 0} · C ${counts['TIER-C'] || 0} · D ${counts['TIER-D'] || 0}`;
      previous.disabled = result.offset <= 0;
      next.disabled = result.offset + result.limit >= result.total;
      content.replaceChildren(records.length
        ? h('div', { class: 'owner-source-list' }, ...records.map(authorityRecord))
        : h('div', { class: 'owner-source-empty' },
          h('strong', {}, 'No matching authority rows'),
          h('span', {}, 'Change the filters or search terms to see other imported records.')));
    } catch (error) {
      content.replaceChildren(h('div', { class: 'owner-history-error' },
        h('strong', {}, 'Authority register could not be loaded'),
        h('p', {}, error.message || 'Retry to load the imported source records.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadRecords }, 'Retry register')));
      status.textContent = 'Authority register unavailable';
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  const filterForm = h('form', { class: 'owner-source-filter-form', onsubmit: (event) => {
    event.preventDefault();
    filters = {
      search: search.value.trim(),
      program: program.value,
      jurisdiction: jurisdiction.value,
      verificationTier: verificationTier.value,
      packageLevel: packageLevel.value,
    };
    offset = 0;
    loadRecords();
  } },
    labelledField('Search', search, null, search.id),
    labelledField('Program', program, null, program.id),
    labelledField('Jurisdiction', jurisdiction, null, jurisdiction.id),
    labelledField('Recorded evidence tier', verificationTier, null, verificationTier.id),
    labelledField('Candidate package layer', packageLevel, 'Proposed organization only; no rules are activated.', packageLevel.id),
    h('div', { class: 'owner-form-actions' }, h('button', { type: 'submit', class: 'button' }, 'Apply filters')));
  previous.addEventListener('click', () => { offset = Math.max(0, offset - limit); loadRecords(); });
  next.addEventListener('click', () => { offset += limit; loadRecords(); });

  const section = h('section', { class: 'owner-card owner-source-registry', 'aria-labelledby': 'owner-authority-title' },
    h('div', { class: 'owner-section-heading owner-source-heading' },
      h('div', {}, h('span', { class: 'owner-kicker' }, 'IMPORTED LEGAL AUTHORITY EVIDENCE'),
        h('h2', { id: 'owner-authority-title' }, 'Existing SNAP and Medicaid authority register'),
        h('p', { class: 'owner-section-copy' }, 'The original authority rows, verification tiers, citations, and notes are preserved for rules-as-code work. Filter by program, jurisdiction, tier, or search the recorded evidence.')),
      h('span', { class: 'owner-count' }, 'OWNER ONLY')),
    h('div', { class: 'owner-rule-note owner-source-warning' },
      h('strong', {}, 'All rows retained · no rules rejected or activated'),
      h('span', {}, 'This is the existing source register, not a current-law guarantee or executable policy. Previous verification notes are carried forward as recorded; disputed, incomplete, and non-HTTPS source entries remain visible. Rule rejection requires your approval through the chat popup.')),
    sourceMetadata,
    filterForm,
    status,
    content,
    pagination);
  loadRecords();
  return section;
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
    ruleSourceRegistrySection(),
    authorityRegistrySection(),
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
