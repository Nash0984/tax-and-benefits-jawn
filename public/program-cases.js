import { h, api, applyAgencyBranding, requireStaff, wireSignOut } from './shared.js';
import { renderCase } from './program-case-detail.js';
import { createCaseActions } from './program-case-actions.js';
import { renderLifecycleDeadlineSettings, renderProgramCaseRenewals, renderProgramLifecycleQueue } from './program-case-renewals.js';
const applicantMode = new URLSearchParams(location.search).get('applicant') === '1';
const residentMode = applicantMode && new URLSearchParams(location.search).get('resident') === '1';
const packageSelectionKey = 'jawn:program-package';
const validPackageId = (value) => typeof value === 'string' && /^portfolio-[a-f0-9]{24}$/.test(value);
const rail = document.getElementById('case-rail');
const content = document.getElementById('case-content');
const pageStatus = document.getElementById('page-status');
const signOut = document.getElementById('sign-out');
const lifecycleQueueToggle = document.getElementById('lifecycle-queue-toggle');
let catalog = { packages: [] };
let cases = [];
let appealQueue = [];
let selectedId = new URLSearchParams(location.search).get('case') || '';
let currentCase = null;
let applicantPerson = null;
let staffSignoutWired = false;
let preselectedPackageId = '';
let activeStaffRole = null;
let showLifecycleQueue = false;
// Controls only: never retain queue rows or case/person data in this selection.
let lifecycleQueueSelection = {};
window.addEventListener('pagehide', () => { lifecycleQueueSelection = {}; });
window.addEventListener('pageshow', (event) => {
  if (event.persisted && showLifecycleQueue && !applicantMode) renderSelected();
});
const renderLifecycleQueue = () => renderProgramLifecycleQueue({
  openCase: openQueueCase, setStatus, selection: lifecycleQueueSelection,
  onSelectionChange: (selection) => { lifecycleQueueSelection = selection; },
});
const dateToday = () => new Date().toISOString().slice(0, 10);
const dateTime = (value) => value ? new Date(value).toLocaleString() : 'Not updated';
const pretty = (value) => String(value || 'in progress').replaceAll('_', ' ');
const casePath = (id, applicant = applicantMode) => `/api/${applicant ? 'person/' : ''}program-cases/${encodeURIComponent(id)}`;
const field = (id, label, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
const notice = (kind, title, message) => h('div', { class: `message message-${kind} pc-notice`, role: kind === 'error' ? 'alert' : 'status' },
  h('strong', {}, title), message ? h('p', {}, message) : null);
const unpackCase = (payload) => payload?.case || payload;

function setStatus(message, isError = false) {
  pageStatus.textContent = message || '';
  pageStatus.classList.toggle('pc-status-error', isError);
}

function errorScreen(title, error, retry) {
  content.replaceChildren(notice('error', title, error?.message || 'Try again in a moment.'),
    h('button', { type: 'button', class: 'button button-secondary', onclick: retry }, 'Retry'));
}

async function withButton(button, task, message) {
  if (button.disabled) return;
  button.disabled = true;
  setStatus(message);
  try {
    const result = await task();
    const view = unpackCase(result);
    if (view?.id) {
      currentCase = view;
      selectedId = view.id;
      await refreshCases(false);
      renderSelected();
    }
    setStatus('Saved.');
    return result;
  } catch (error) {
    setStatus(error.message || 'This action did not finish. Your unsaved entries remain on screen.', true);
  } finally {
    button.disabled = false;
  }
}

async function refreshCases(reloadCurrent = true) {
  const path = applicantMode ? '/api/person/program-cases' : '/api/program-cases';
  const result = await api(path);
  cases = Array.isArray(result?.cases) ? result.cases : [];
  renderRail();
  if (reloadCurrent && selectedId && cases.some((item) => item.id === selectedId)) await openCase(selectedId);
  else if (!cases.some((item) => item.id === selectedId)) {
    selectedId = '';
    currentCase = null;
    renderSelected();
  }
}

function renderRail() {
  const heading = applicantMode ? 'Your cases' : 'Case queue';
  const description = `${cases.length} separate program ${cases.length === 1 ? 'case' : 'cases'}`;
  const rows = cases.map((item) => h('button', {
    type: 'button', class: 'pc-case-item', 'aria-current': item.id === selectedId ? 'true' : null,
    onclick: () => openCase(item.id),
  }, h('strong', {}, item.reference || `${item.programCode} case`),
  h('span', {}, `${item.programCode} · ${item.jurisdictionCode}`),
  h('span', {}, `${pretty(item.workflowState || item.state)} · Updated ${dateTime(item.updatedAt)}`),
  applicantMode && item.noticeSummary?.unreadCount
    ? h('span', { class: 'pc-appeal-status' }, `${item.noticeSummary.unreadCount} new notice${item.noticeSummary.unreadCount === 1 ? '' : 's'} to read`)
    : null,
  item.appealStatus ? h('span', { class: 'pc-appeal-status' },
    `Review request: ${pretty(item.appealStatus)} (${item.appealRequestCount || 0} total)`) : null,
  item.nextStep ? h('span', { class: 'pc-muted' }, item.nextStep) : null));
  rail.replaceChildren(h('div', { class: 'pc-rail-head' }, h('h2', {}, heading), h('p', {}, description)),
    h('div', { class: 'pc-case-list' }, rows.length ? rows :
      h('div', { class: 'pc-empty' }, h('strong', {}, applicantMode ? 'No cases are linked to this sign-in' : 'No program cases yet'),
        h('p', {}, applicantMode ? 'If you expected a case, contact the staff member who provided your access code.' : 'Start a separate case for a program from the source catalog.'))));
}

async function openCase(id) {
  showLifecycleQueue = false;
  updateLifecycleQueueToggle();
  selectedId = id;
  renderRail();
  content.replaceChildren(h('section', { class: 'pc-panel pc-loading', 'aria-live': 'polite' },
    h('span', { class: 'pc-skeleton pc-skeleton-heading', 'aria-hidden': 'true' }),
    h('span', { class: 'pc-skeleton', 'aria-hidden': 'true' }), h('p', {}, 'Loading case details…')));
  try {
    const result = await api(casePath(id));
    currentCase = unpackCase(result);
    renderSelected();
    const url = new URL(location.href);
    url.searchParams.set('case', id);
    history.replaceState(null, '', url);
  } catch (error) {
    errorScreen('Case details could not be loaded', error, () => openCase(id));
  }
}

async function openQueueCase(id, eventId) {
  showLifecycleQueue = false;
  updateLifecycleQueueToggle();
  await openCase(id);
  const report = content.querySelector(`[data-lifecycle-event="${CSS.escape(eventId)}"]`);
  const heading = report?.querySelector('h3');
  if (report) {
    report.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    heading?.focus({ preventScroll: true });
  }
}

function updateLifecycleQueueToggle() {
  lifecycleQueueToggle.textContent = showLifecycleQueue ? 'Back to program cases' : 'Renewal and change queue';
}

function showAccessCode(result, id) {
  const applicantUrl = `/program-cases.html?applicant=1&case=${encodeURIComponent(id)}`;
  const panel = h('section', { class: 'pc-panel', role: 'status' },
    h('h3', {}, 'Access code — shown once'),
    h('p', {}, `Person ID: ${result.personId || 'Not supplied'}`),
    h('p', { class: 'pc-code' }, result.code || 'No code returned'),
    h('p', { class: 'pc-muted' }, `Expires ${dateTime(result.expiresAt)}. Give the code and person ID directly to the intended applicant.`),
    h('a', { class: 'button button-secondary', href: applicantUrl }, 'Open applicant sign-in'));
  content.prepend(panel);
  panel.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
}

function renderSelected() {
  if (showLifecycleQueue && !applicantMode) {
    content.replaceChildren(renderLifecycleQueue());
    return;
  }
  if (!currentCase) {
    renderStartPanel();
    return;
  }
  content.replaceChildren(...renderCase(currentCase, { applicant: applicantMode,
    actions: createCaseActions({ getCase: () => currentCase, applicant: applicantMode, withButton, setStatus, showAccessCode }) }),
  renderProgramCaseRenewals(currentCase, { applicant: applicantMode, refresh: reloadSelectedCase, setStatus }));
}

async function reloadSelectedCase() {
  if (!selectedId) return;
  const result = await api(casePath(selectedId));
  currentCase = unpackCase(result);
  renderSelected();
  await refreshCases(false);
}

function renderStartPanel() {
  if (showLifecycleQueue && !applicantMode) {
    content.replaceChildren(renderLifecycleQueue());
    return;
  }
  if (applicantMode) {
    content.replaceChildren(notice('info', 'Your program information', 'Select a case to review or update its facts. Cases remain separate by program; staff make any final decision.'));
    return;
  }
  const allPackages = catalog.packages || [];
  const packages = allPackages.filter((pkg) => pkg.current === true);
  const choices = h('select', { class: 'input input-wide', id: 'package-choice', required: true },
    h('option', { value: '' }, 'Choose a source package'),
    packages.map((pkg) => h('option', { value: pkg.id }, `${pkg.programCode} · ${pkg.jurisdictionCode} · ${pkg.ruleCount} named rules${pkg.scopeIssue ? ' · scope review needed' : ''}${pkg.executionIssue ? ' · execution review needed' : ''} · ${pkg.sourceRevision?.slice(0, 8) || 'source version unavailable'}`)));
  if (packages.some((pkg) => pkg.id === preselectedPackageId)) choices.value = preselectedPackageId;
  const packageSearch = h('input', { class: 'input input-wide', id: 'package-search', type: 'search', maxlength: '100',
    placeholder: 'Filter by program or jurisdiction' });
  const packageCount = h('p', { class: 'hint', role: 'status' }, `${packages.length} current rule sources available`);
  packageSearch.addEventListener('input', () => {
    const selected = choices.value;
    const query = packageSearch.value.trim().toLocaleLowerCase();
    const matching = packages.filter((pkg) => `${pkg.programCode} ${pkg.jurisdictionCode}`.toLocaleLowerCase().includes(query));
    choices.replaceChildren(h('option', { value: '' }, 'Choose a source package'),
      matching.map((pkg) => h('option', { value: pkg.id },
        `${pkg.programCode} · ${pkg.jurisdictionCode} · ${pkg.ruleCount} named rules${pkg.scopeIssue ? ' · scope review needed' : ''}${pkg.executionIssue ? ' · execution review needed' : ''} · ${pkg.id.slice(-6)}`)));
    if (matching.some((pkg) => pkg.id === selected)) choices.value = selected;
    packageCount.textContent = `${matching.length} matching rule sources`;
  });
  const policyDate = h('input', { class: 'input input-wide', id: 'policy-date', type: 'date', value: dateToday(), required: true });
  const form = h('form', { class: 'pc-form' },
    h('h2', {}, 'Start a program case'),
    h('p', { class: 'pc-muted' }, 'A new record receives synthetic, program-specific identifiers. No person details are needed to create it. Facts are never copied from another program.'),
    h('div', { class: 'pc-field-grid' },
      field('package-search', 'Find a program rule source', packageSearch), packageCount,
      field('package-choice', 'Source package', choices),
      field('policy-date', 'Policy date', policyDate, 'Select the date used for this case’s named-rule check.')),
    h('button', { type: 'submit', class: 'button', disabled: packages.length === 0 }, 'Create separate case'));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    await withButton(button, async () => {
      const result = await api('/api/program-cases', { method: 'POST', body: { packageId: choices.value, policyDate: policyDate.value } });
      const view = unpackCase(result);
      if (view?.id) {
        currentCase = view; selectedId = view.id;
        await refreshCases(false);
        renderSelected();
        setStatus('Separate program case created.');
      }
      return null;
    }, 'Creating a program case…');
  });
  const packageInfo = allPackages.map((pkg) => h('details', { class: 'pc-package-row' },
    h('summary', {}, `${pkg.programCode} · ${pkg.jurisdictionCode}${pkg.current === false ? ' · historical source' : ''}`),
    h('p', {}, `${pkg.ruleCount} named rules · ${pkg.requiredFacts?.length || 0} required facts`),
    pkg.scopeIssue ? h('p', { class: 'message message-warning' }, `Scope review needed: ${pkg.scopeIssue}`) : null,
    pkg.executionIssue ? h('p', { class: 'message message-warning' }, `Execution issue: ${pkg.executionIssue}`) : null));
  const panels = [h('section', { class: 'pc-panel' }, form),
    h('section', { class: 'pc-panel' }, h('h3', {}, 'Available source packages'),
      h('p', { class: 'pc-muted' }, 'Only current packages can start a new case. Historical and scope-review sources remain visible for transparency; citations do not certify current legal coverage.'),
      h('details', { class: 'pc-package-row' }, h('summary', {}, 'Catalog repository, revision, and scope'),
        h('p', {}, `Repository: ${catalog.repository || 'Not supplied'}`),
        h('p', {}, `Revision: ${catalog.revision || 'Not supplied'}`),
        h('p', {}, `Scope: ${catalog.scope || 'Not supplied'}`)),
      packageInfo.length ? packageInfo : h('p', { class: 'pc-empty' }, 'No source packages were returned. Retry to check the catalog.'))];
  if (activeStaffRole === 'admin') panels.push(renderLifecycleDeadlineSettings(catalog));
  content.replaceChildren(...panels);
  const refreshQueue = h('button', { type: 'button', class: 'button button-secondary' }, 'Refresh requests');
  const queueContent = h('div', { class: 'pc-appeal-queue-list' });
  const drawQueue = () => {
    queueContent.replaceChildren(appealQueue.length
      ? appealQueue.map((appeal) => h('article', { class: 'pc-appeal-queue-item' },
        h('div', {}, h('strong', {}, `${appeal.caseReference} · ${appeal.programCode} · ${appeal.jurisdictionCode}`),
          h('p', {}, `${appeal.status === 'filed_in_workspace' ? 'Recorded for agency review' : String(appeal.status).replaceAll('_', ' ')} · ${appeal.noticeTitle}`),
          h('p', { class: 'pc-source' }, `Received ${dateTime(appeal.createdAt)}`)),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => openCase(appeal.caseId) }, 'Open linked case')))
      : h('p', { class: 'pc-muted' }, 'No resident review requests are waiting in this agency.'));
  };
  refreshQueue.addEventListener('click', async () => {
    refreshQueue.disabled = true;
    try {
      appealQueue = (await api('/api/program-case-appeals')).appeals || [];
      drawQueue();
    } catch (error) {
      queueContent.replaceChildren(notice('error', 'Requests could not be refreshed', error.message || 'Try again.'));
    } finally { refreshQueue.disabled = false; }
  });
  drawQueue();
  content.append(h('section', { class: 'pc-panel pc-appeal-queue' },
    h('h3', {}, 'Requests for staff review'),
    h('p', { class: 'pc-muted' }, 'Each request opens its linked case and preserved decision evidence. A prepared handoff is not sent to an authority.'),
    refreshQueue, queueContent));
}

async function loadCatalog() {
  const response = await api('/api/program-cases/catalog');
  catalog = response || { packages: [] };
}

async function staffStart() {
  const queryPackageId = new URLSearchParams(location.search).get('package');
  if (validPackageId(queryPackageId)) {
    preselectedPackageId = queryPackageId;
    try { sessionStorage.setItem(packageSelectionKey, queryPackageId); } catch { /* Continue with the in-page selection when storage is unavailable. */ }
  }
  try {
    const session = await requireStaff();
    activeStaffRole = session.user?.role || null;
    lifecycleQueueToggle.hidden = false;
    lifecycleQueueToggle.onclick = () => {
      showLifecycleQueue = !showLifecycleQueue;
      updateLifecycleQueueToggle();
      if (currentCase) renderSelected();
      else renderStartPanel();
    };
    updateLifecycleQueueToggle();
    try {
      const storedPackageId = sessionStorage.getItem(packageSelectionKey);
      if (!preselectedPackageId && validPackageId(storedPackageId)) preselectedPackageId = storedPackageId;
      sessionStorage.removeItem(packageSelectionKey);
    } catch { /* Selection is optional after successful staff authentication. */ }
    applyAgencyBranding(session);
    const agency = session.agencyName || session.agency?.name;
    if (agency) document.getElementById('agency-title').textContent = `${agency} · Program cases`;
    document.getElementById('caseworker-name').textContent = session.user?.name || session.user?.email || '';
    document.getElementById('policy-link').hidden = false;
    if (!staffSignoutWired) {
      signOut.addEventListener('click', () => { lifecycleQueueSelection = {}; });
      wireSignOut(signOut);
      staffSignoutWired = true;
    }
    document.getElementById('mode-kicker').textContent = 'CASE MANAGEMENT · SOURCE-BOUND RULE CHECKS';
    document.getElementById('page-description').textContent = 'Create a separate program record, review its named sources, and record an explicit staff decision.';
    await loadCatalog();
    await refreshCases();
    appealQueue = (await api('/api/program-case-appeals')).appeals || [];
    if (!selectedId) renderStartPanel();
  } catch (error) {
    errorScreen('Program cases unavailable', error, staffStart);
  }
}

function applicantSignIn() {
  const personId = h('input', { class: 'input input-wide', id: 'person-id', type: 'text', autocomplete: 'off', required: true });
  const code = h('input', { class: 'input input-wide', id: 'person-code', type: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', required: true });
  const form = h('form', { class: 'pc-form' },
    h('h2', {}, 'Sign in to your program case'),
    h('p', { class: 'pc-muted' }, 'Use the person ID and one-time access code given to you by staff. This view only shows cases linked to your sign-in.'),
    field('person-id', 'Your person ID', personId, 'The identifier on the notice from your agency.'),
    field('person-code', 'Your access code', code, 'A staff member gives you this code.'),
    h('button', { class: 'button', type: 'submit' }, 'Continue'));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await api('/api/person/signin', { method: 'POST', body: { personId: personId.value.trim(), code: code.value.trim() } });
      applicantPerson = result?.person || personId.value.trim();
      signOut.hidden = false;
      try {
        await refreshCases();
        setStatus('Signed in. Only cases bound to your account are shown.');
      } catch (error) {
        errorScreen('Signed in, but your cases could not be loaded', error, async () => {
          try { await refreshCases(); } catch (retryError) { errorScreen('Your cases are still unavailable', retryError, applicantStart); }
        });
      }
    } catch (error) {
      setStatus(error.message, true);
      code.value = '';
      code.focus();
    } finally { button.disabled = false; }
  });
  content.replaceChildren(h('section', { class: 'pc-panel' }, form));
}

async function applicantSignOut() {
  if (residentMode) {
    location.assign('/resident');
    return;
  }
  signOut.disabled = true;
  try {
    await api('/api/person/signout', { method: 'POST', body: {} });
    applicantPerson = null; cases = []; currentCase = null; selectedId = '';
    signOut.hidden = true;
    renderRail();
    applicantSignIn();
    setStatus('You are signed out.');
  } catch (error) { setStatus(`Sign-out could not be confirmed: ${error.message}`, true); }
  finally { signOut.disabled = false; }
}

async function applicantStart() {
  document.body.classList.add('pc-applicant');
  document.getElementById('mode-kicker').textContent = 'APPLICANT VIEW · PRIVATE PROGRAM RECORDS';
  document.getElementById('page-description').textContent = 'Review and update only the facts in your own program cases.';
  document.getElementById('directory-link').hidden = true;
  document.getElementById('consent-link').hidden = false;
  document.getElementById('consent-link').href = '/consent.html';
  document.getElementById('agency-title').textContent = 'Your program cases';
  signOut.hidden = !residentMode;
  if (residentMode) signOut.textContent = 'Return to your applications';
  signOut.addEventListener('click', applicantSignOut);
  try {
    const session = await api('/api/person/session');
    applyAgencyBranding(session);
    if (session?.agencyName) document.getElementById('agency-title').textContent = `${session.agencyName} · Your cases`;
    applicantPerson = session?.person || null;
    if (!applicantPerson) {
      renderRail();
      applicantSignIn();
      return;
    }
    signOut.hidden = false;
    await refreshCases();
  } catch (error) {
    renderRail();
    errorScreen('Applicant case view unavailable', error, applicantStart);
  }
}

if (applicantMode) applicantStart();
else staffStart();
