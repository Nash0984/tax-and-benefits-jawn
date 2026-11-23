import { api, h, applyAgencyBranding } from '/shared.js';
import { getResidentNextStep, matchesProgramJurisdiction, matchesSourceJurisdiction } from './jurisdiction.js';
import { filterSourceCoverage, listSourceCoverage, sourceJurisdictionLabel } from './sourceCoverage.js';
import { readDirectoryFilters, directoryFilterUrl } from './filterState.js';

const list = document.getElementById('program-list');
const familyList = document.getElementById('family-list');
const listingHeading = document.getElementById('listing-heading');
const statePanel = document.getElementById('directory-state');
const filtersForm = document.getElementById('filters');
const searchInput = document.getElementById('program-search');
const familyFilter = document.getElementById('family-filter');
const jurisdictionFilter = document.getElementById('jurisdiction-filter');
const categoryFilter = document.getElementById('category-filter');
const count = document.getElementById('result-count');
const sourceCoverageDetails = document.getElementById('source-coverage-details');
const sourceCoverageSummary = document.getElementById('source-coverage-summary');
const sourceCoverageNote = document.getElementById('source-coverage-note');
const sourceCoverageCount = document.getElementById('source-coverage-count');
const sourceCoverageList = document.getElementById('source-coverage-list');
const clearButton = document.getElementById('clear-filters');
const simulationForm = document.getElementById('simulation-form');
const simulationProgram = document.getElementById('simulation-program');
const simulationButton = document.getElementById('simulation-button');
const simulationResult = document.getElementById('simulation-result');
const simulationError = document.getElementById('simulation-error');
let programs = [];
let families = [];
let sourceCoverage = [];
let directoryLoaded = false;
let staffDirectory = false;
let agencyJurisdiction = '';
const filterControls = { q: searchInput, family: familyFilter, jurisdiction: jurisdictionFilter, category: categoryFilter };

function restoreFilters() {
  const state = readDirectoryFilters(location.search, agencyJurisdiction);
  for (const [key, control] of Object.entries(filterControls)) {
    control.value = key === 'q' || [...control.options].some((option) => option.value === state[key]) ? state[key] : '';
  }
}

function changeFilters(replace = false) {
  const state = Object.fromEntries(Object.entries(filterControls).map(([key, control]) => [key, control.value]));
  const url = directoryFilterUrl(location.href, state);
  if (url !== `${location.pathname}${location.search}${location.hash}`) {
    history[replace ? 'replaceState' : 'pushState'](null, '', url);
  }
  render();
}
const packageSelectionKey = 'jawn:program-package';
const validPackageId = (value) => typeof value === 'string' && /^portfolio-[a-f0-9]{24}$/.test(value);

function rememberPackageSelection(id) {
  if (!validPackageId(id)) return;
  try { sessionStorage.setItem(packageSelectionKey, id); } catch { /* The query parameter remains available for an authenticated visit. */ }
}

function approvedSourceUrl(value) {
  try {
    const parsed = new URL(value);
    const allowedDomains = ['pa.gov', 'phila.gov', 'uesfacts.org'];
    const allowed = allowedDomains.some((domain) => parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`));
    return parsed.protocol === 'https:' && allowed ? parsed.href : null;
  } catch {
    return null;
  }
}

function safeExternalLink(url, label, className = 'source-link') {
  const approvedUrl = approvedSourceUrl(url);
  if (!approvedUrl) return null;
  return h('a', { class: className, href: approvedUrl, target: '_blank', rel: 'noopener noreferrer' }, label);
}

function formatDate(value) {
  if (!value) return 'Not provided';
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

function createCard(program) {
  const isSourceReview = program.workflowStatus === 'source-review';
  const card = h('article', { class: `program-card${isSourceReview ? ' source-review' : ''}` });
  const headingRow = h('div', { class: 'card-topline' },
    h('h3', {}, program.name),
    h('span', { class: 'short-name' }, program.shortName));
  const tags = h('div', { class: 'tags', 'aria-label': 'Program details' },
    program.familyName ? h('span', { class: 'tag family-tag' }, `Family: ${program.familyName}`) : null,
    h('span', { class: 'tag' }, program.jurisdiction),
    h('span', { class: 'tag' }, program.category));
  const left = h('div', {},
    headingRow,
    h('p', { class: 'card-summary' }, program.summary),
    tags);
  const status = h('p', { class: 'status-line' }, program.statusLabel);
  const authority = h('p', { class: 'authority' },
    h('strong', {}, isSourceReview ? 'Responsible authority' : 'Decision-maker'), program.authority);
  const side = h('div', { class: 'card-side' }, status, authority);
  const nextStep = getResidentNextStep(program);
  const nextStepLink = nextStep && safeExternalLink(
    nextStep.url,
    `${nextStep.label} (opens in a new tab)`,
    'action-link',
  );
  if (nextStepLink) {
    nextStepLink.setAttribute('aria-label',
      `Next step for ${nextStep.programName} in ${nextStep.jurisdiction}: ${nextStep.label} (opens in a new tab)`);
    side.append(h('section', {
      class: 'resident-next-step',
      'aria-label': `Next step for ${nextStep.programName} in ${nextStep.jurisdiction}`,
    },
    h('strong', {}, `Next step for ${program.shortName || program.name}`),
    h('p', {}, 'Continue on the linked site. This directory listing does not submit an application or decide eligibility.'),
    nextStepLink));
    if (program.id === 'snap-pa') {
      side.append(h('p', { class: 'snap-note' },
        'If the agency asked for pay information, use ', h('a', { href: '/apply.html' }, 'your application number and code'),
        ' to share it for staff review. To apply for SNAP, use Pennsylvania’s official application link above.'));
    }
  } else {
    side.append(h('section', { class: 'resident-next-step is-unavailable', 'aria-label': 'Next step unavailable' },
      h('strong', {}, 'No verified next step available'),
      h('p', {}, `A verified destination is not available for ${program.name} in ${program.jurisdiction}. Check the listed source before acting.`)));
  }
  if (program.sourceUrl && program.sourceLabel) {
    const sourceLink = safeExternalLink(program.sourceUrl, `Review source: ${program.sourceLabel} (opens in a new tab)`);
    if (sourceLink) side.append(sourceLink);
  }
  card.append(left, side);
  return card;
}

function normalized(value) {
  return String(value || '').toLocaleLowerCase();
}

function programMatchesText(program, query) {
  const searchable = [program.name, program.shortName, program.jurisdiction, program.level, program.authority,
    program.category, program.summary, program.statusLabel, program.familyName, program.familyId].filter(Boolean).join(' ');
  return !query || normalized(searchable).includes(query);
}

function filteredPrograms() {
  const query = normalized(searchInput.value.trim());
  const familyId = familyFilter.value;
  const jurisdiction = jurisdictionFilter.value;
  const category = categoryFilter.value;
  return programs.filter((program) =>
    (!query || programMatchesText(program, query)) &&
    (!familyId || program.familyId === familyId) &&
    matchesProgramJurisdiction(program, jurisdiction) &&
    (!category || program.category === category));
}

function familyMatchesText(family, query) {
  const searchable = [family.id, family.name, family.category, family.summary, family.coverageNote,
    ...(family.jurisdictions || []),
    ...(family.sourceWorkflows || []).flatMap((workflow) => [workflow.id, workflow.programCode, workflow.jurisdictionCode])].filter(Boolean).join(' ');
  return !query || normalized(searchable).includes(query);
}

function createFamilyCard(family, familyPrograms) {
  const available = familyPrograms.length > 0;
  const workflows = Array.isArray(family.sourceWorkflows) ? family.sourceWorkflows : [];
  const hasWorkflows = workflows.length > 0;
  const actualCount = familyPrograms.length;
  const card = h('article', { class: `family-card${available ? '' : ' family-card-config'}` });
  const status = available ? 'Local listings available' : hasWorkflows ? 'Source workflows available' : 'Jurisdiction setup needed';
  const action = available
    ? h('button', {
      class: 'family-view-button',
      type: 'button',
      'aria-label': `Show all listings for ${family.name}`,
      onclick: () => {
        familyFilter.value = family.id;
        searchInput.value = '';
        categoryFilter.value = '';
        changeFilters();
        listingHeading.tabIndex = -1;
        listingHeading.focus({ preventScroll: true });
        listingHeading.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      },
    }, `View ${actualCount} ${actualCount === 1 ? 'listing' : 'listings'}`)
    : h('span', { class: 'family-no-action' }, 'No local listing yet');
  card.append(
    h('div', { class: 'family-card-top' },
      h('span', { class: 'family-category' }, family.category),
      h('span', { class: `family-status${available || hasWorkflows ? ' is-available' : ''}` }, status)),
    h('h3', {}, family.name),
    h('p', { class: 'family-summary' }, family.summary),
    h('p', { class: 'family-coverage' }, family.coverageNote),
    h('div', { class: 'family-card-bottom' },
      h('span', { class: 'family-listing-count' },
        available ? `${actualCount} directory ${actualCount === 1 ? 'listing' : 'listings'}`
          : hasWorkflows ? `${workflows.length} current source ${workflows.length === 1 ? 'workflow' : 'workflows'}` : 'Directory coverage only'),
      action),
  );
  if (family.jurisdictions?.length) {
    card.append(h('details', { class: 'family-jurisdictions' },
      h('summary', {}, `${family.jurisdictions.length} states or service areas represented`),
      h('p', {}, family.jurisdictions.join(', '))));
  }
  if (hasWorkflows && staffDirectory) card.append(sourceWorkflowPicker(family, workflows));
  return card;
}

function sourceWorkflowPicker(family, workflows) {
  const jurisdictions = [...new Set(workflows.map((item) => item.jurisdictionCode).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const scopeId = `workflow-scope-${family.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const sourceId = `workflow-source-${family.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const scope = h('select', { class: 'filter-input', id: scopeId, required: true },
    h('option', { value: '' }, 'Choose a state or service area'), jurisdictions.map((value) => h('option', { value }, value.toUpperCase())));
  const source = h('select', { class: 'filter-input', id: sourceId, required: true, disabled: true },
    h('option', { value: '' }, 'Choose a state or service area first'));
  const launch = h('a', { class: 'family-view-button family-source-link', href: '/program-cases.html', 'aria-disabled': 'true',
    onclick: (event) => {
      if (!source.value || !validPackageId(source.value)) {
        event.preventDefault();
        source.focus();
        return;
      }
      rememberPackageSelection(source.value);
      launch.href = `/program-cases.html?package=${encodeURIComponent(source.value)}`;
    } }, 'Open staff case workflow');
  const updateSource = () => {
    const matches = workflows.filter((item) => item.jurisdictionCode === scope.value);
    source.replaceChildren(h('option', { value: '' }, matches.length ? 'Choose a source workflow' : 'No workflow for this jurisdiction'),
      ...matches.map((item) => h('option', { value: item.id },
        `${item.programCode} · ${item.jurisdictionCode.toUpperCase()}${item.effectiveFrom ? ` · source date ${item.effectiveFrom}` : ''}${item.manualReviewRequired ? ' · manual review' : ''} · …${item.id.slice(-8)}`)));
    source.disabled = matches.length === 0;
    source.value = '';
    launch.setAttribute('aria-disabled', 'true');
    launch.href = '/program-cases.html';
  };
  scope.addEventListener('change', updateSource);
  source.addEventListener('change', () => {
    launch.setAttribute('aria-disabled', validPackageId(source.value) ? 'false' : 'true');
    if (validPackageId(source.value)) launch.href = `/program-cases.html?package=${encodeURIComponent(source.value)}`;
  });
  return h('section', { class: 'family-source-workflow', 'aria-label': `${family.name} staff source workflows` },
    h('strong', {}, 'Agency staff · source-bound case workflow'),
    h('p', {}, family.category === 'Tax credits'
      ? 'Tax-credit review uses source-bound staff cases and development receipts. Keep the credit’s evidence and decision distinct from the tax return and its filing receipt.'
      : 'Choose an exact source jurisdiction and package. A case is created only after staff submit the separate case form.'),
    h('div', { class: 'family-workflow-controls' },
      h('div', { class: 'filter-field' }, h('label', { for: scopeId }, 'Source jurisdiction'), scope),
      h('div', { class: 'filter-field' }, h('label', { for: sourceId }, 'Source package'), source)),
    launch);
}

function resetFilters() {
  searchInput.value = '';
  familyFilter.value = '';
  categoryFilter.value = '';
  changeFilters();
  searchInput.focus();
}

function renderSourceCoverage() {
  const mappedFamilies = new Set(sourceCoverage.map((entry) => entry.familyId));
  const familiesWithoutSources = families.filter((family) => !mappedFamilies.has(family.id));
  const jurisdictions = new Set(sourceCoverage.map((entry) => entry.jurisdictionCode));
  const allStatesAndDc = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'
    .split(' ');
  const hasEveryState = allStatesAndDc.every((code) => jurisdictions.has(code));
  sourceCoverageSummary.textContent = `${sourceCoverage.length} current mapped rule-source packages · ${mappedFamilies.size} of ${families.length} program families`;
  sourceCoverageNote.textContent = [
    hasEveryState ? 'The mapped set includes all 50 states and D.C.' : 'The mapped set does not yet include every state and D.C.',
    `${jurisdictions.size} jurisdiction codes appear, including federal or local scopes where mapped.`,
    'A package is not a complete eligibility workflow or an application pathway.',
  ].join(' ');
  if (familiesWithoutSources.length) {
    sourceCoverageNote.textContent += ` No current mapped source package is listed for: ${familiesWithoutSources.map((family) => family.name).join(', ')}. This is a gap in this catalog, not evidence those programs do not exist.`;
  }
  const matches = filterSourceCoverage(sourceCoverage, families, {
    query: searchInput.value,
    familyId: familyFilter.value,
    jurisdiction: jurisdictionFilter.value,
    category: categoryFilter.value,
  });
  sourceCoverageCount.textContent = `${matches.length} of ${sourceCoverage.length} mapped source packages match the current filters.`;
  if (!sourceCoverageDetails.open) {
    sourceCoverageList.replaceChildren();
    return;
  }
  sourceCoverageList.replaceChildren(...matches.map((entry) => h('li', { class: 'source-coverage-item' },
    h('div', { class: 'source-coverage-item-heading' },
      h('strong', {}, entry.familyName),
      h('span', { class: 'source-coverage-code' }, entry.programCode)),
    h('p', {}, sourceJurisdictionLabel(entry.jurisdictionCode)),
    h('p', { class: 'source-coverage-meta' },
      `Latest rule date: ${entry.effectiveFrom || 'not recorded'} · ${
        entry.manualReviewRequired ? 'some rules need staff review' : 'no additional manual-review flag recorded'}`))));
}

function showEmpty(title, message, withReset) {
  statePanel.replaceChildren(h('h3', {}, title), h('p', {}, message));
  if (withReset) statePanel.append(h('button', { class: 'clear-button', type: 'button', onclick: resetFilters }, 'Clear filters'));
  statePanel.hidden = false;
}

function render() {
  if (!directoryLoaded) return;
  const query = normalized(searchInput.value.trim());
  const matches = filteredPrograms();
  const jurisdiction = jurisdictionFilter.value;
  const category = categoryFilter.value;
  const selectedFamily = familyFilter.value;
  const familyCards = families.filter((family) => {
    if (selectedFamily && family.id !== selectedFamily) return false;
    const linked = programs.filter((program) => program.familyId === family.id);
    const linkedAfterScope = linked.filter((program) =>
      matchesProgramJurisdiction(program, jurisdiction) &&
      (!category || program.category === category));
    const sourceAfterScope = (family.sourceWorkflows || []).some((workflow) =>
      matchesSourceJurisdiction(workflow, jurisdiction));
    const textHit = familyMatchesText(family, query);
    const listingHit = linked.some((program) => programMatchesText(program, query));
    if (jurisdiction && linkedAfterScope.length === 0 && !sourceAfterScope) return false;
    if (category && linkedAfterScope.length === 0 && family.category !== category) return false;
    return textHit || listingHit || Boolean(selectedFamily);
  });
  renderSourceCoverage();

  familyList.replaceChildren(...familyCards.map((family) => {
    const scopedPrograms = programs.filter((program) => program.familyId === family.id
      && matchesProgramJurisdiction(program, jurisdiction));
    const scopedWorkflows = (family.sourceWorkflows || []).filter((workflow) =>
      matchesSourceJurisdiction(workflow, jurisdiction));
    return createFamilyCard({
      ...family,
      sourceWorkflows: scopedWorkflows,
      jurisdictions: [...new Set([
        ...scopedPrograms.map((program) => program.jurisdiction),
        ...scopedWorkflows.map((workflow) => workflow.jurisdictionCode.toUpperCase()),
      ])],
    }, scopedPrograms);
  }));
  list.replaceChildren(...matches.map(createCard));
  list.hidden = matches.length === 0;
  listingHeading.hidden = matches.length === 0;
  count.textContent = `${familyCards.length} ${familyCards.length === 1 ? 'program group' : 'program groups'} in view · ${matches.length} of ${programs.length} state or service-area listings shown`;
  const context = document.getElementById('directory-context');
  context.textContent = jurisdiction
    ? `Showing: ${jurisdiction}. The agency may have additional local requirements.`
    : 'Choose a state or service area below, or explore all listings.';
  if (jurisdiction) context.dataset.jurisdiction = jurisdiction;
  else delete context.dataset.jurisdiction;

  if (!matches.length && !familyCards.length) {
    showEmpty('No programs match those filters', 'Try another search term or remove one of the filters. Program families and local listings are shown separately.', true);
  } else if (!matches.length) {
    showEmpty('No local listing in this view', 'The program groups above may still describe broader information. They are not applications; use a local listing when one is available.', false);
  } else {
    statePanel.hidden = true;
  }
}

function populateFilter(select, values, firstLabel) {
  select.replaceChildren(h('option', { value: '' }, firstLabel));
  [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b)).forEach((value) => {
    select.append(h('option', { value }, value));
  });
}

function populateFamilyFilter() {
  familyFilter.replaceChildren(h('option', { value: '' }, 'All program families'));
  [...families].sort((a, b) => a.name.localeCompare(b.name)).forEach((family) => {
    const countLabel = Number.isFinite(family.instanceCount) ? ` · ${family.instanceCount} listings` : '';
    familyFilter.append(h('option', { value: family.id }, `${family.name}${countLabel}`));
  });
}

function populateSimulationPrograms() {
  const supported = programs.filter((program) => program.workflowStatus !== 'source-review' && program.id);
  simulationProgram.replaceChildren(...supported.map((program) =>
    h('option', { value: program.id }, `${program.name} — ${program.authority}`)));
  simulationButton.disabled = supported.length === 0;
  if (!supported.length) simulationProgram.append(h('option', { value: '' }, 'No available listing routes'));
}

async function runSimulation(event) {
  event.preventDefault();
  const supported = programs.filter((program) => program.workflowStatus !== 'source-review');
  if (!supported.some((program) => program.id === simulationProgram.value)) {
    simulationError.replaceChildren(h('strong', {}, 'Choose an available program listing'), h('p', {}, 'Family identifiers and source-review candidates cannot be simulated.'));
    simulationError.hidden = false;
    return;
  }
  simulationButton.disabled = true;
  simulationButton.textContent = 'Checking route…';
  simulationResult.hidden = true;
  simulationError.hidden = true;
  try {
    const result = await api('/api/programs/simulate', {
      method: 'POST',
      body: { programId: simulationProgram.value, fixtureId: 'synthetic-route-test-v1' },
    });
    simulationResult.replaceChildren(
      h('strong', {}, 'Route check passed — development test only'),
      h('p', {}, result.message),
      h('dl', { class: 'simulation-facts' },
        h('div', {}, h('dt', {}, 'Program'), h('dd', {}, result.programName)),
        h('div', {}, h('dt', {}, 'Authority listed'), h('dd', {}, result.authority)),
        h('div', {}, h('dt', {}, 'Route-check reference'), h('dd', {}, result.receiptId)),
        h('div', {}, h('dt', {}, 'Application status'), h('dd', {}, 'Not assessed by this test')),
        h('div', {}, h('dt', {}, 'Eligibility decision'), h('dd', {}, 'Not evaluated')),
        h('div', {}, h('dt', {}, 'Authority receipt'), h('dd', {}, 'Not part of this test')),
      ),
    );
    simulationResult.hidden = false;
  } catch (error) {
    simulationError.replaceChildren(h('strong', {}, 'The route test could not run'), h('p', {}, error.message || 'Try again.'));
    simulationError.hidden = false;
  } finally {
    simulationButton.disabled = false;
    simulationButton.textContent = 'Run route check';
  }
}

function showLoadError(error) {
  programs = [];
  families = [];
  simulationButton.disabled = true;
  simulationProgram.disabled = true;
  familyList.replaceChildren();
  list.hidden = true;
  list.setAttribute('aria-busy', 'false');
  count.textContent = 'Directory unavailable';
  showEmpty('We could not load the program directory', error.message || 'Please check your connection and try again.', false);
  statePanel.append(h('button', { class: 'clear-button', type: 'button', onclick: loadDirectory }, 'Try again'));
}

searchInput.addEventListener('input', () => changeFilters(true));
searchInput.addEventListener('change', () => changeFilters());
familyFilter.addEventListener('change', () => changeFilters());
jurisdictionFilter.addEventListener('change', () => changeFilters());
categoryFilter.addEventListener('change', () => changeFilters());
  sourceCoverageDetails.addEventListener('toggle', renderSourceCoverage);
window.addEventListener('popstate', () => { if (directoryLoaded) { restoreFilters(); render(); } });
clearButton.addEventListener('click', resetFilters);
filtersForm.addEventListener('submit', (event) => event.preventDefault());
simulationForm.addEventListener('submit', runSimulation);

async function loadDirectory() {
  directoryLoaded = false;
  simulationButton.disabled = true;
  simulationProgram.disabled = true;
  list.setAttribute('aria-busy', 'true');
  statePanel.hidden = true;
  count.textContent = 'Loading directory…';
  try {
    const [directory, session] = await Promise.all([api('/api/programs'), api('/api/session')]);
    if (!directory || !Array.isArray(directory.programs) || !Array.isArray(directory.families)) {
      throw new Error('The directory response did not include program listings and family coverage.');
    }
    programs = directory.programs;
    families = directory.families;
    sourceCoverage = listSourceCoverage(families);
    staffDirectory = Boolean(session?.user);
    applyAgencyBranding(session, { pageLabel: 'Benefits directory' });
    const agencyName = session?.agencyId && session.agencyName ? session.agencyName : '';
    const jurisdiction = /^[A-Z]{2}$/.test(session?.stateCode ?? '') ? session.stateCode : '';
    agencyJurisdiction = jurisdiction;
    document.getElementById('directory-context').dataset.agencyJurisdiction = jurisdiction;
    document.getElementById('disclaimer').textContent = directory.disclaimer || 'Family coverage is informational. Use an actual listing to confirm current requirements and follow the responsible authority’s instructions.';
    const reviewed = formatDate(directory.reviewedOn);
    document.getElementById('review-meta').textContent = `Local listings reviewed ${reviewed}`;
    document.getElementById('footer-review').textContent = `Local-source review date: ${reviewed}. This is not confirmation that all national sources have been reviewed.`;
    document.getElementById('coverage-note').textContent = directory.coverageNote || '';
    populateFamilyFilter();
    populateFilter(jurisdictionFilter, [
      ...(jurisdiction ? [jurisdiction] : []),
      ...programs.map((program) => program.jurisdiction),
      ...families.flatMap((family) => family.jurisdictions || []),
    ], 'All states and service areas');
    if (jurisdiction && [...jurisdictionFilter.options].some((option) => option.value === jurisdiction)) {
      jurisdictionFilter.value = jurisdiction;
    }
    populateFilter(categoryFilter, [...programs, ...families].map((entry) => entry.category), 'All categories');
    populateSimulationPrograms();
    simulationProgram.disabled = false;
    list.setAttribute('aria-busy', 'false');
    directoryLoaded = true;
    restoreFilters();
    changeFilters(true);
  } catch (error) {
    showLoadError(error);
  }
}

loadDirectory();
