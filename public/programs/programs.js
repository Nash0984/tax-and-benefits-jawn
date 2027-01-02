import { foldRow } from '/folds.js';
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
const sourceCoverageNote = document.getElementById('source-coverage-note');
const sourceCoverageCount = document.getElementById('source-coverage-count');
const sourceCoverageList = document.getElementById('source-coverage-list');
const clearButton = document.getElementById('clear-filters');
let programs = [];
let families = [];
let sourceCoverage = [];
let approvedSourceDomains = [];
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
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    const allowed = approvedSourceDomains.some((domain) => parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`));
    return allowed ? parsed.href : null;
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
  const nextStep = getResidentNextStep(program);
  const nextStepLink = nextStep && safeExternalLink(nextStep.url, `${nextStep.label} (new tab)`, 'usa-button action-link');
  nextStepLink?.setAttribute('aria-label',
    `Next step for ${nextStep.programName} in ${nextStep.jurisdiction}: ${nextStep.label} (opens in a new tab)`);
  const source = program.sourceUrl && program.sourceLabel
    ? safeExternalLink(program.sourceUrl, `${program.sourceLabel} (new tab)`) : null;
  const card = foldRow(program.name, { note: program.shortName !== program.name ? program.shortName : '', value: program.jurisdiction },
    h('p', {}, program.summary),
    h('p', {}, `${program.authority} decides who qualifies.`),
    program.familyName ? h('p', { class: 'directory-small' }, `Part of ${program.familyName}`) : null,
    nextStepLink ? h('p', {}, nextStepLink)
      : h('p', { class: 'next-step-missing' }, 'We don’t have a checked link for this one. Look at the source first.'),
    nextStepLink && program.workflowStatus === 'synthetic-review'
      ? h('p', { class: 'directory-small' }, 'Already applied? ', h('a', { href: '/apply.html' }, 'Send proof of income')) : null,
    source ? h('p', { class: 'directory-small' }, 'Source: ', source) : null);
  card.classList.add('program-card');
  if (isSourceReview) card.classList.add('source-review');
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
  const workflows = Array.isArray(family.sourceWorkflows) ? family.sourceWorkflows : [];
  const total = familyPrograms.length;
  const card = foldRow(family.name, { note: family.category, value: total ? `${total} ${total === 1 ? 'place' : 'places'} to apply` : '' },
    h('p', {}, family.summary),
    total ? h('p', {}, h('button', {
      class: 'usa-button usa-button--outline family-view-button',
      type: 'button',
      'aria-label': `Show where to apply for ${family.name}`,
      onclick: () => {
        familyFilter.value = family.id;
        searchInput.value = '';
        categoryFilter.value = '';
        changeFilters();
        listingHeading.tabIndex = -1;
        listingHeading.focus({ preventScroll: true });
        listingHeading.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      },
    }, 'Show where to apply')) : h('p', { class: 'directory-small' }, 'Ask your local agency how to apply.'),
    family.jurisdictions?.length ? h('p', { class: 'directory-small' }, `Rules on file for ${family.jurisdictions.join(', ')}`) : null,
    workflows.length && staffDirectory ? sourceWorkflowPicker(family, workflows) : null);
  card.classList.add('family-card');
  return card;
}

function sourceWorkflowPicker(family, workflows) {
  const jurisdictions = [...new Set(workflows.map((item) => item.jurisdictionCode).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const scopeId = `workflow-scope-${family.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const sourceId = `workflow-source-${family.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const scope = h('select', { class: 'filter-input', id: scopeId, required: true },
    h('option', { value: '' }, 'Choose'), jurisdictions.map((value) => h('option', { value }, value.toUpperCase())));
  const source = h('select', { class: 'filter-input', id: sourceId, required: true, disabled: true },
    h('option', { value: '' }, 'Choose a place first'));
  const launch = h('a', { class: 'usa-button family-source-link', href: '/program-cases.html', 'aria-disabled': 'true',
    onclick: (event) => {
      if (!source.value || !validPackageId(source.value)) {
        event.preventDefault();
        source.focus();
        return;
      }
      rememberPackageSelection(source.value);
      launch.href = `/program-cases.html?package=${encodeURIComponent(source.value)}`;
    } }, 'Start a case');
  const updateSource = () => {
    const matches = workflows.filter((item) => item.jurisdictionCode === scope.value);
    source.replaceChildren(h('option', { value: '' }, matches.length ? 'Choose' : 'None for this place'),
      ...matches.map((item) => h('option', { value: item.id },
        `${item.programCode}, ${item.jurisdictionCode.toUpperCase()}${item.effectiveFrom ? `, from ${item.effectiveFrom}` : ''}${item.manualReviewRequired ? ', staff review' : ''} (${item.id.slice(-8)})`)));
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
    h('h3', {}, 'For staff: start a case'),
    h('div', { class: 'family-workflow-controls' },
      h('div', { class: 'filter-field' }, h('label', { for: scopeId }, 'Place'), scope),
      h('div', { class: 'filter-field' }, h('label', { for: sourceId }, 'Rules'), source)),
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
  sourceCoverageNote.textContent = `We have rules for ${mappedFamilies.size} of ${families.length} programs${hasEveryState ? ', in every state and D.C.' : ''}${
    familiesWithoutSources.length ? ` Still missing: ${familiesWithoutSources.map((family) => family.name).join(', ')}.` : ''}`;
  const matches = filterSourceCoverage(sourceCoverage, families, {
    query: searchInput.value,
    familyId: familyFilter.value,
    jurisdiction: jurisdictionFilter.value,
    category: categoryFilter.value,
  });
  sourceCoverageCount.textContent = `Showing ${matches.length} of ${sourceCoverage.length}`;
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
      `${entry.effectiveFrom ? `From ${entry.effectiveFrom}` : 'No start date'}${entry.manualReviewRequired ? '. Some rules need staff review.' : ''}`))));
}

function showEmpty(title, message, withReset) {
  statePanel.replaceChildren(h('h3', {}, title), h('p', {}, message));
  if (withReset) statePanel.append(h('button', { type: 'button', class: 'button button-secondary', onclick: resetFilters }, 'Clear filters'));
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
  document.getElementById('family-part').hidden = familyCards.length === 0;
  count.textContent = `${familyCards.length} ${familyCards.length === 1 ? 'program' : 'programs'}. ${matches.length ? `${matches.length} of ${programs.length} places to apply.` : ''}`.trim();
  const context = document.getElementById('directory-context');
  if (jurisdiction) context.dataset.jurisdiction = jurisdiction;
  else delete context.dataset.jurisdiction;

  if (!matches.length && !familyCards.length) {
    showEmpty('Nothing matches', 'Try another word, or clear the filters.', true);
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
  familyFilter.replaceChildren(h('option', { value: '' }, 'All'));
  [...families].sort((a, b) => a.name.localeCompare(b.name)).forEach((family) => {
    const countLabel = Number.isFinite(family.instanceCount) && family.instanceCount ? ` (${family.instanceCount})` : '';
    familyFilter.append(h('option', { value: family.id }, `${family.name}${countLabel}`));
  });
}

function showLoadError(error) {
  programs = [];
  families = [];
  familyList.replaceChildren();
  document.getElementById('family-part').hidden = true;
  listingHeading.hidden = true;
  list.hidden = true;
  list.setAttribute('aria-busy', 'false');
  count.textContent = 'Directory unavailable';
  showEmpty('The list did not load', error.message || 'Please check your connection and try again.', false);
  statePanel.append(h('button', { type: 'button', class: 'button button-secondary', onclick: loadDirectory }, 'Try again'));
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

async function loadDirectory() {
  directoryLoaded = false;
  list.setAttribute('aria-busy', 'true');
  statePanel.hidden = true;
  count.textContent = 'Loading…';
  try {
    const [directory, session] = await Promise.all([api('/api/programs'), api('/api/session')]);
    if (!directory || !Array.isArray(directory.programs) || !Array.isArray(directory.families)) {
      throw new Error('The directory response did not include program listings and family coverage.');
    }
    programs = directory.programs;
    families = directory.families;
    approvedSourceDomains = Array.isArray(directory.approvedSourceDomains)
      ? directory.approvedSourceDomains
        .filter((domain) => typeof domain === 'string' && domain.trim())
        .map((domain) => domain.trim().toLowerCase())
      : [];
    sourceCoverage = listSourceCoverage(families);
    staffDirectory = Boolean(session?.user);
    applyAgencyBranding(session, { pageLabel: 'Benefits directory' });
    const agencyName = session?.agencyId && session.agencyName ? session.agencyName : '';
    const jurisdiction = /^[A-Z]{2}$/.test(session?.stateCode ?? '') ? session.stateCode : '';
    agencyJurisdiction = jurisdiction;
    document.getElementById('directory-context').dataset.agencyJurisdiction = jurisdiction;
    document.getElementById('disclaimer').textContent = directory.disclaimer || '';
    const reviewed = formatDate(directory.reviewedOn);
    document.getElementById('review-meta').textContent = `Places to apply were last checked ${reviewed}.`;
    document.getElementById('coverage-note').textContent = directory.coverageNote || '';
    populateFamilyFilter();
    populateFilter(jurisdictionFilter, [
      ...(jurisdiction ? [jurisdiction] : []),
      ...programs.map((program) => program.jurisdiction),
      ...families.flatMap((family) => family.jurisdictions || []),
    ], 'All');
    if (jurisdiction && [...jurisdictionFilter.options].some((option) => option.value === jurisdiction)) {
      jurisdictionFilter.value = jurisdiction;
    }
    populateFilter(categoryFilter, [...programs, ...families].map((entry) => entry.category), 'All');
    list.setAttribute('aria-busy', 'false');
    directoryLoaded = true;
    restoreFilters();
    changeFilters(true);
  } catch (error) {
    showLoadError(error);
  }
}

loadDirectory();
