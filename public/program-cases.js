import { caseName, caseState, counted, packageName } from './program-names.js';
import { foldList, foldRow, foldSection, reveal } from './folds.js';
import { h, api, applyAgencyBranding, requireStaff, wireSignOut } from './shared.js';
import { renderCase } from './program-case-detail.js';
import { createCaseActions } from './program-case-actions.js';
import { packagePeriodLabel } from './program-package-period.js';
import { renderEmergencyOrders } from './emergency-orders.js';
import { renderLifecycleDeadlineSettings, renderProgramCaseRenewals, renderProgramLifecycleQueue } from './program-case-renewals.js';
const applicantMode = new URLSearchParams(location.search).get('applicant') === '1';
const residentMode = applicantMode && new URLSearchParams(location.search).get('resident') === '1';
const packageSelectionKey = 'jawn:program-package';
const validPackageId = (value) => typeof value === 'string' && /^portfolio-[a-f0-9]{24}$/.test(value);
const caseList = document.getElementById('case-rail-list');
const caseListStatus = document.getElementById('case-rail-status');
const policyReviewFilter = document.getElementById('case-policy-review');
const evidenceReviewFilter = document.getElementById('case-evidence-review');
const content = document.getElementById('case-content');
const pageStatus = document.getElementById('page-status');
const signOut = document.getElementById('sign-out');
const lifecycleQueueToggle = document.getElementById('lifecycle-queue-toggle');
const emergencyOrdersToggle = document.getElementById('emergency-orders-toggle');
let catalog = { packages: [] };
let cases = [];
let caseListRequest = 0;
let appealQueue = [];
let selectedId = new URLSearchParams(location.search).get('case') || '';
let currentCase = null;
let applicantPerson = null;
let staffSignoutWired = false;
let preselectedPackageId = '';
let activeStaffRole = null;
let showLifecycleQueue = false;
// The home page links straight to renewals and changes. That part opens once, with the first case.
let openRenewals = applicantMode && location.hash === '#renewals';
let showEmergencyOrders = !applicantMode && location.hash === '#emergency-orders';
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
      const refreshQcEvidence = !applicantMode && currentCase?.id === view.id && Boolean(currentCase.qcCorrections);
      currentCase = view;
      selectedId = view.id;
      await refreshCases(false);
      if (refreshQcEvidence) await openCase(view.id);
      else renderSelected();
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
  const request = ++caseListRequest;
  const filter = applicantMode ? 'all' : policyReviewFilter.value;
  const evidenceFilter = applicantMode ? 'all' : evidenceReviewFilter.value;
  const params = new URLSearchParams();
  if (filter !== 'all') params.set('policyReview', filter);
  if (evidenceFilter !== 'all') params.set('evidenceReview', evidenceFilter);
  const query = params.size ? `?${params}` : '';
  const path = applicantMode ? '/api/person/program-cases' : `/api/program-cases${query}`;
  let result;
  try {
    result = await api(path);
  } catch (error) {
    if (request === caseListRequest) throw error;
    return;
  }
  if (request !== caseListRequest) return;
  cases = Array.isArray(result?.cases) ? result.cases : [];
  // Someone with one case came for that case.
  if (applicantMode && !selectedId && cases.length === 1) selectedId = cases[0].id;
  renderRail();
  if (!reloadCurrent) return;
  // An explicit staff link can point past the first page of the unfiltered case list.
  const selectedAvailable = selectedId && ((!applicantMode && filter === 'all') || cases.some((item) => item.id === selectedId));
  if (selectedAvailable) await openCase(selectedId);
  else {
    selectedId = '';
    currentCase = null;
    renderSelected();
  }
}

async function filterCases() {
  caseList.replaceChildren();
  caseListStatus.textContent = 'Loading cases…';
  try {
    await refreshCases(false);
  } catch (error) {
    caseListStatus.textContent = error.message || 'The case queue could not be loaded.';
    caseList.replaceChildren(h('button', { class: 'pc-case-item', type: 'button', onclick: filterCases }, 'Retry case queue'));
  }
}

function renderRail() {
  const filtered = !applicantMode && (policyReviewFilter.value !== 'all' || evidenceReviewFilter.value !== 'all');
  caseListStatus.textContent = counted(cases.length, 'case');
  const rows = cases.map((item) => {
    const returnedReports = applicantMode
      ? item.lifecycleEvents?.filter((report) => report.status === 'needs_information').length : 0;
    return h('button', {
    type: 'button', class: 'pc-case-item', 'aria-current': item.id === selectedId ? 'true' : null,
    onclick: () => openCase(item.id),
  }, h('strong', {}, caseName(item, applicantMode)),
  h('span', {}, `${item.reference || 'Case'}. ${caseState(item, applicantMode)}`),
  !applicantMode && item.pendingEvidenceCount > 0 ? h('span', { class: 'pc-evidence-review-status' },
    `${item.pendingEvidenceCount} ${item.pendingEvidenceCount === 1 ? 'submission' : 'submissions'} awaiting staff review`) : null,
  !applicantMode && item.policyReview ? h('span', { class: 'pc-policy-review-status' },
    `${item.policyReview.status === 'replacement_available' ? 'Replacement available' : 'Coverage unavailable'} · ${item.policyReview.policyDate}`) : null,
  applicantMode && item.noticeSummary?.unreadCount
    ? h('span', { class: 'pc-appeal-status' }, `${item.noticeSummary.unreadCount} new notice${item.noticeSummary.unreadCount === 1 ? '' : 's'} to read`)
    : null,
  returnedReports ? h('span', { class: 'pc-appeal-status' },
    `${returnedReports} ${returnedReports === 1 ? 'report needs' : 'reports need'} more information`) : null,
  item.appealStatus ? h('span', { class: 'pc-appeal-status' },
    `Review request: ${pretty(item.appealStatus)} (${item.appealRequestCount || 0} total)`) : null,
  );
  });
  caseList.replaceChildren(...(rows.length ? rows : [
    h('div', { class: 'pc-empty' }, h('strong', {}, applicantMode ? 'No cases are linked to this sign-in'
      : evidenceReviewFilter.value === 'pending' ? 'No evidence is waiting for staff review'
        : filtered ? 'No cases match these filters' : 'No program cases yet'),
    h('p', {}, applicantMode ? 'If you expected a case, contact the staff member who provided your access code.'
       : evidenceReviewFilter.value === 'pending' ? 'New resident and partner submissions will appear here until agency staff review them.'
        : filtered ? 'Choose another case queue filter.' : 'Start one on the right.')),
  ]));
}

async function openCase(id) {
  showLifecycleQueue = false;
  showEmergencyOrders = false;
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
    if (url.searchParams.get('case') !== id) url.hash = '';
    url.searchParams.set('case', id);
    history.replaceState(null, '', url);
    if (openRenewals) {
      openRenewals = false;
      const part = content.querySelector('.pc-renewals-part');
      if (part) {
        part.querySelector('details').open = true;
        part.scrollIntoView({ block: 'start' });
        part.querySelector('summary').focus({ preventScroll: true });
      }
    }
    if (applicantMode && /^#renewal-(request|draft)-[a-f0-9-]{36}$/.test(url.hash)) {
      const target = document.getElementById(url.hash.slice(1));
      if (target && content.contains(target)) reveal(target).focus();
    }
  } catch (error) {
    errorScreen('Case details could not be loaded', error, () => openCase(id));
  }
}

async function openQueueCase(id, eventId) {
  showLifecycleQueue = false;
  showEmergencyOrders = false;
  updateLifecycleQueueToggle();
  await openCase(id);
  const report = content.querySelector(`[data-lifecycle-event="${CSS.escape(eventId)}"]`);
  const heading = report?.querySelector('h3');
  if (report) {
    reveal(report);
    report.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    heading?.focus({ preventScroll: true });
  }
}

function updateLifecycleQueueToggle() {
  lifecycleQueueToggle.textContent = showLifecycleQueue ? 'Back to cases' : 'Renewals and changes';
  emergencyOrdersToggle.textContent = showEmergencyOrders ? 'Back to cases' : 'Emergency orders';
}

function showAccessCode(result, id) {
  const applicantUrl = `/program-cases.html?applicant=1&case=${encodeURIComponent(id)}`;
  const panel = h('section', { class: 'pc-panel', role: 'status' },
    h('h3', {}, 'Access code, shown once'),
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
  if (showEmergencyOrders) {
    content.replaceChildren(renderEmergencyOrders({ setStatus }));
    return;
  }
  if (!currentCase) {
    renderStartPanel();
    return;
  }
  const panels = renderCase(currentCase, { applicant: applicantMode,
    actions: createCaseActions({ getCase: () => currentCase, applicant: applicantMode, withButton, setStatus, showAccessCode }) });
  if (!currentCase.intakePolicy) {
    const reports = currentCase.lifecycleEvents ?? [];
    const waiting = reports.filter(({ status }) => status === (applicantMode ? 'needs_information' : 'submitted')).length;
    const renewals = foldSection(renderProgramCaseRenewals(currentCase, { applicant: applicantMode, refresh: reloadSelectedCase, setStatus }),
      { value: waiting ? `${waiting} need${waiting === 1 ? 's' : ''} you` : reports.length ? counted(reports.length, 'report') : 'None yet', open: waiting > 0 });
    renewals.classList.add('pc-renewals-part');
    (panels.find((panel) => panel.classList.contains('case-letters')) ?? panels.find((panel) => panel.classList.contains('case-work')))
      ?.querySelector('.folds').append(renewals);
  }
  content.replaceChildren(...panels);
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
  if (showEmergencyOrders) {
    content.replaceChildren(renderEmergencyOrders({ setStatus }));
    return;
  }
  if (applicantMode) {
    content.replaceChildren(notice('info', 'Your program information', 'Choose a case to see it.'));
    return;
  }
  const allPackages = catalog.packages || [];
  const packages = allPackages.filter((pkg) => pkg.current === true);
  const sourceOption = (pkg) => h('option', { value: pkg.id }, pkg.usesVerifiedReferences
    ? `${pkg.title} · verified references`
    : `${packageName(pkg)}${packagePeriodLabel(pkg, packages)}${pkg.scopeIssue || pkg.executionIssue ? ' (needs review)' : ''}`);
  const choices = h('select', { class: 'input input-wide', id: 'package-choice', required: true },
    h('option', { value: '' }, 'Choose a program'), packages.map(sourceOption));
  if (packages.some((pkg) => pkg.id === preselectedPackageId)) choices.value = preselectedPackageId;
  const packageSearch = h('input', { class: 'input input-wide', id: 'package-search', type: 'search', maxlength: '100',
    placeholder: 'SNAP, Colorado' });
  const packageCount = h('p', { class: 'hint', role: 'status' }, packages.length
    ? `${packages.length} to choose from`
    : 'None of your programs can start a case yet.');
  packageSearch.addEventListener('input', () => {
    const selected = choices.value;
    const query = packageSearch.value.trim().toLocaleLowerCase();
    const matching = packages.filter((pkg) => `${pkg.programCode} ${pkg.jurisdictionCode} ${pkg.title ?? ''}`.toLocaleLowerCase().includes(query));
    choices.replaceChildren(h('option', { value: '' }, 'Choose a program'), ...matching.map(sourceOption));
    if (matching.some((pkg) => pkg.id === selected)) choices.value = selected;
    packageCount.textContent = `${matching.length} found`;
  });
  const policyDate = h('input', { class: 'input input-wide', id: 'policy-date', type: 'date', value: dateToday(), required: true });
  const form = h('form', { class: 'pc-form' },
    h('h2', {}, 'Start a case'),
    cases.length ? h('p', { class: 'pc-muted' }, 'Or choose a case from the list to keep working on it.') : null,
    h('div', { class: 'pc-field-grid' },
      h('div', { class: 'field' }, h('label', { for: 'package-search' }, 'Find a program'), packageSearch, packageCount),
      field('package-choice', 'Program', choices),
      field('policy-date', 'Application date', policyDate, 'For taxes, a day in the tax year.')),
    h('button', { type: 'submit', class: 'button', disabled: packages.length === 0 }, 'Start case'));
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
        setStatus('Case started.');
      }
      return null;
    }, 'Creating a program case…');
  });
  const packageInfo = () => allPackages.map((pkg) => h('li', {}, h('strong', {}, packageName(pkg)),
    ` ${counted(pkg.ruleCount, 'rule')}, ${counted(pkg.requiredFacts?.length || 0, 'fact')}.`,
    pkg.scopeIssue ? ` Needs review: ${pkg.scopeIssue}` : null, pkg.executionIssue ? ` Cannot run: ${pkg.executionIssue}` : null));
  const sourceList = h('ul', { class: 'pc-list' });
  const sources = foldRow('Programs and their rules', { value: String(allPackages.length) },
    h('p', { class: 'pc-muted' }, `From ${catalog.repository || 'the rules library'}, version ${String(catalog.revision || 'unknown').slice(0, 8)}. Only current rules can start a case.`),
    sourceList);
  // Hundreds of programs are drawn only when someone asks to see them.
  sources.addEventListener('toggle', () => { if (sources.open && !sourceList.childElementCount) sourceList.append(...packageInfo()); });
  const refreshQueue = h('button', { type: 'button', class: 'button button-secondary' }, 'Refresh requests');
  const queueContent = h('div', { class: 'pc-appeal-queue-list' });
  const queueCount = h('span', {});
  const drawQueue = () => {
    queueCount.textContent = appealQueue.length ? `${appealQueue.length} waiting` : 'None';
    queueContent.replaceChildren(appealQueue.length
      ? appealQueue.map((appeal) => h('article', { class: 'pc-appeal-queue-item' },
        h('div', {}, h('strong', {}, `${appeal.caseReference}, ${appeal.programCode}`),
          h('p', {}, `${appeal.status === 'filed_in_workspace' ? 'Recorded for agency review' : String(appeal.status).replaceAll('_', ' ')} · ${appeal.noticeTitle}`),
          h('p', { class: 'pc-source' }, `Received ${dateTime(appeal.createdAt)}`)),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => openCase(appeal.caseId) }, 'Open linked case')))
      : h('p', { class: 'pc-muted' }, 'No one is waiting for a review.'));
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
  content.replaceChildren(h('section', { class: 'pc-panel' }, form), foldList('', [
    foldRow('Requests for review', { value: queueCount, open: appealQueue.length > 0 }, h('div', { class: 'pc-appeal-queue' }, refreshQueue, queueContent)),
    sources,
    activeStaffRole === 'admin' ? foldSection(renderLifecycleDeadlineSettings(catalog)) : null,
  ]));
}

async function loadCatalog() {
  const response = await api('/api/program-cases/catalog');
  const assigned = new Set(response.assignedProgramCodes || []);
  catalog = { ...response, packages: response.packages.filter(({ programCode }) => assigned.has(programCode.toUpperCase())) };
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
    lifecycleQueueToggle.onclick = () => {
      showLifecycleQueue = !showLifecycleQueue;
      showEmergencyOrders = false;
      updateLifecycleQueueToggle();
      if (currentCase) renderSelected();
      else renderStartPanel();
    };
    emergencyOrdersToggle.onclick = () => {
      showEmergencyOrders = !showEmergencyOrders;
      showLifecycleQueue = false;
      updateLifecycleQueueToggle();
      if (currentCase) renderSelected();
      else renderStartPanel();
      if (showEmergencyOrders) document.getElementById('emergency-orders-heading').focus();
    };
    updateLifecycleQueueToggle();
    try {
      const storedPackageId = sessionStorage.getItem(packageSelectionKey);
      if (!preselectedPackageId && validPackageId(storedPackageId)) preselectedPackageId = storedPackageId;
      sessionStorage.removeItem(packageSelectionKey);
    } catch { /* Selection is optional after successful staff authentication. */ }
    applyAgencyBranding(session, { pageLabel: 'Program cases' });
    document.getElementById('caseworker-name').textContent = session.user?.name || session.user?.email || '';
    document.getElementById('policy-link').hidden = false;
    document.getElementById('rule-correction-link').hidden = false;
    if (!staffSignoutWired) {
      signOut.addEventListener('click', () => { lifecycleQueueSelection = {}; });
      wireSignOut(signOut);
      staffSignoutWired = true;
    }
    await loadCatalog();
    appealQueue = (await api('/api/program-case-appeals')).appeals || [];
    // Everything is loaded before the first draw, so nothing a person has started typing is drawn over.
    await refreshCases();
    lifecycleQueueToggle.hidden = false;
    emergencyOrdersToggle.hidden = false;
    document.getElementById('case-filters').hidden = false;
    policyReviewFilter.onchange = filterCases;
    evidenceReviewFilter.onchange = filterCases;
  } catch (error) {
    errorScreen('Program cases unavailable', error, staffStart);
  }
}

function applicantSignIn() {
  const personId = h('input', { class: 'input input-wide', id: 'person-id', type: 'text', autocomplete: 'off', required: true });
  const code = h('input', { class: 'input input-wide', id: 'person-code', type: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', required: true });
  const form = h('form', { class: 'pc-form' },
    h('h2', {}, 'Sign in to your case'),
    h('p', {}, 'See where your case stands, renew, report a change or send proof.'),
    field('person-id', 'Your person ID', personId, 'It is on your notice from the agency.'),
    field('person-code', 'Your access code', code, 'Agency staff give you this. It works once, for 24 hours.'),
    h('button', { class: 'button', type: 'submit' }, 'Sign in'),
    h('details', { class: 'fold fold-alone' }, h('summary', {}, h('span', { class: 'fold-title' }, 'I don’t have a code')),
      h('div', { class: 'fold-body' }, h('p', {}, 'Ask the agency that has your case for a new code. Each code works once.'),
        h('p', {}, 'Haven’t applied yet? ', h('a', { href: '/application.html' }, 'Start an application'), '.'))));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await api('/api/person/signin', { method: 'POST', body: { personId: personId.value.trim(), code: code.value.trim() } });
      applicantPerson = result?.person || personId.value.trim();
      signOut.hidden = false;
      document.body.classList.remove('pc-signed-out');
      try {
        await refreshCases();
        setStatus('You are signed in.');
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
  document.body.classList.add('pc-signed-out');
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
  document.getElementById('case-rail-heading').textContent = 'Your cases';
  document.getElementById('page-title').textContent = 'Your cases';
  document.getElementById('directory-link').hidden = true;
  document.getElementById('consent-link').hidden = false;
  document.getElementById('consent-link').href = '/consent.html';
  document.getElementById('agency-title').textContent = 'Your program cases';
  signOut.hidden = !residentMode;
  if (residentMode) signOut.textContent = 'Return to your applications';
  signOut.addEventListener('click', applicantSignOut);
  try {
    const session = await api('/api/person/session');
    applyAgencyBranding(session, { pageLabel: 'Your cases' });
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
