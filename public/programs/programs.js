import { api, h } from '/shared.js';

const list = document.getElementById('program-list');
const statePanel = document.getElementById('directory-state');
const filtersForm = document.getElementById('filters');
const searchInput = document.getElementById('program-search');
const jurisdictionFilter = document.getElementById('jurisdiction-filter');
const categoryFilter = document.getElementById('category-filter');
const count = document.getElementById('result-count');
const clearButton = document.getElementById('clear-filters');
const simulationForm = document.getElementById('simulation-form');
const simulationProgram = document.getElementById('simulation-program');
const simulationButton = document.getElementById('simulation-button');
const simulationResult = document.getElementById('simulation-result');
const simulationError = document.getElementById('simulation-error');
let programs = [];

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
  const link = h('a', { class: className, href: approvedUrl, target: '_blank', rel: 'noopener noreferrer' }, label);
  return link;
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
  const left = h('div', {},
    headingRow,
    h('p', { class: 'card-summary' }, program.summary),
    h('div', { class: 'tags', 'aria-label': 'Program details' },
      h('span', { class: 'tag' }, program.jurisdiction),
      h('span', { class: 'tag' }, program.category)));

  const status = h('p', { class: 'status-line' }, program.statusLabel);
  const authority = h('p', { class: 'authority' }, h('strong', {}, isSourceReview ? 'Responsible authority' : 'Decision-maker'), program.authority);
  const side = h('div', { class: 'card-side' }, status, authority);

  if (isSourceReview) {
    side.append(h('p', { class: 'authority' }, 'No application action is offered while this source is being verified.'));
  } else if (program.actionUrl && program.actionLabel) {
    const applicationLink = safeExternalLink(program.actionUrl, `${program.actionLabel} (opens in a new tab)`, 'action-link');
    if (applicationLink) side.append(applicationLink);
    if (program.id === 'snap-pa') {
      side.append(h('p', { class: 'snap-note' },
        'This directory’s ', h('a', { href: '/apply.html' }, 'synthetic income-review workflow'),
        ' is not a complete SNAP application and does not send an application to Pennsylvania. Use the official Pennsylvania link above to apply.'));
    }
  }

  if (program.sourceUrl && program.sourceLabel) {
    const sourceLink = safeExternalLink(program.sourceUrl, `Verify details: ${program.sourceLabel} (opens in a new tab)`);
    if (sourceLink) side.append(sourceLink);
  }
  card.append(left, side);
  return card;
}

function filteredPrograms() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const jurisdiction = jurisdictionFilter.value;
  const category = categoryFilter.value;
  return programs.filter((program) => {
    const searchable = [program.name, program.shortName, program.jurisdiction, program.level, program.authority,
      program.category, program.summary, program.statusLabel].filter(Boolean).join(' ').toLocaleLowerCase();
    return (!query || searchable.includes(query)) &&
      (!jurisdiction || program.jurisdiction === jurisdiction) &&
      (!category || program.category === category);
  });
}

function showEmpty(title, message, withReset) {
  statePanel.replaceChildren(h('h3', {}, title), h('p', {}, message));
  if (withReset) {
    statePanel.append(h('button', { class: 'clear-button', type: 'button', onclick: resetFilters }, 'Clear filters'));
  }
  statePanel.hidden = false;
  list.hidden = true;
}

function render() {
  const matches = filteredPrograms();
  list.replaceChildren(...matches.map(createCard));
  list.hidden = matches.length === 0;
  statePanel.hidden = matches.length !== 0;
  count.textContent = `Showing ${matches.length} of ${programs.length} programs`;
  if (!matches.length) showEmpty('No programs match those filters', 'Try a different search term or remove one of the filters.', true);
}

function resetFilters() {
  searchInput.value = '';
  jurisdictionFilter.value = '';
  categoryFilter.value = '';
  render();
  searchInput.focus();
}

function populateFilter(select, values, firstLabel) {
  select.replaceChildren(h('option', { value: '' }, firstLabel));
  [...new Set(values)].sort((a, b) => a.localeCompare(b)).forEach((value) => {
    select.append(h('option', { value }, value));
  });
}

function populateSimulationPrograms() {
  const supported = programs.filter((program) => program.workflowStatus !== 'source-review');
  simulationProgram.replaceChildren(...supported.map((program) => h('option', { value: program.id }, `${program.name} — ${program.authority}`)));
}

async function runSimulation(event) {
  event.preventDefault();
  simulationButton.disabled = true;
  simulationButton.textContent = 'Checking local route…';
  simulationResult.hidden = true;
  simulationError.hidden = true;
  try {
    const result = await api('/api/programs/simulate', {
      method: 'POST',
      body: { programId: simulationProgram.value, fixtureId: 'synthetic-route-test-v1' },
    });
    simulationResult.replaceChildren(
      h('strong', {}, 'Simulation only — nothing was submitted'),
      h('p', {}, result.message),
      h('dl', { class: 'simulation-facts' },
        h('div', {}, h('dt', {}, 'Program'), h('dd', {}, result.programName)),
        h('div', {}, h('dt', {}, 'Authority listed'), h('dd', {}, result.authority)),
        h('div', {}, h('dt', {}, 'Local simulation reference'), h('dd', {}, result.receiptId)),
        h('div', {}, h('dt', {}, 'Application complete'), h('dd', {}, 'No — not assessed')),
        h('div', {}, h('dt', {}, 'Eligibility decision'), h('dd', {}, 'Not evaluated')),
        h('div', {}, h('dt', {}, 'Sent to authority'), h('dd', {}, 'No')),
      ),
    );
    simulationResult.hidden = false;
  } catch (error) {
    simulationError.replaceChildren(h('strong', {}, 'The route test could not run'), h('p', {}, error.message || 'Try again.'));
    simulationError.hidden = false;
  } finally {
    simulationButton.disabled = false;
    simulationButton.textContent = 'Run synthetic route test';
  }
}

searchInput.addEventListener('input', render);
jurisdictionFilter.addEventListener('change', render);
categoryFilter.addEventListener('change', render);
clearButton.addEventListener('click', resetFilters);
filtersForm.addEventListener('submit', (event) => event.preventDefault());
simulationForm.addEventListener('submit', runSimulation);

async function loadDirectory() {
  try {
    const directory = await api('/api/programs');
    if (!directory || !Array.isArray(directory.programs)) throw new Error('The directory response was incomplete.');
    programs = directory.programs;
    document.title = directory.title || 'Philadelphia-area benefits and assistance';
    document.getElementById('disclaimer').textContent = directory.disclaimer || 'This directory is informational. Official agencies and partners control program rules, decisions, and application channels.';
    if (directory.demoOnly) {
      const noticeHeading = document.getElementById('directory-notice-heading');
      noticeHeading.textContent = 'Demonstration directory · important information';
    }
    const reviewed = formatDate(directory.reviewedOn);
    document.getElementById('review-meta').textContent = `Directory reviewed ${reviewed}`;
    document.getElementById('footer-review').textContent = `Directory information last reviewed: ${reviewed}.`;
    document.getElementById('coverage-note').textContent = directory.coverageNote || '';
    populateFilter(jurisdictionFilter, programs.map((program) => program.jurisdiction), 'All jurisdictions');
    populateFilter(categoryFilter, programs.map((program) => program.category), 'All categories');
    populateSimulationPrograms();
    list.setAttribute('aria-busy', 'false');
    render();
  } catch (error) {
    list.hidden = true;
    list.setAttribute('aria-busy', 'false');
    count.textContent = 'Directory unavailable';
    showEmpty('We could not load the program directory', error.message || 'Please check your connection and try again.', false);
    statePanel.append(h('button', { class: 'clear-button', type: 'button', onclick: loadDirectory }, 'Try again'));
  }
}

loadDirectory();
