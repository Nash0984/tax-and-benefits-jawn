import { fieldApplies, interviewFieldsAtStep, nextInterviewStep } from './application-navigation.js';
import { element, fieldControl } from './application-view.js';

const bannerTitleNode = document.querySelector('#interview-banner-title');
const unifiedNavNode = document.querySelector('#interview-unified-nav');
const titleNode = document.querySelector('#interview-title');
const kickerNode = document.querySelector('#interview-kicker');
const subtitleNode = document.querySelector('#interview-subtitle');
const statusNode = document.querySelector('#interview-status');
const root = document.querySelector('#interview-content');

let definition = null;
let selectedPrograms = [];
let answers = {};
let step = 0;
let evaluation = null;
let errorMessage = '';
let busy = false;

function parseRoute() {
  const path = window.location.pathname.replace(/\/+$/, '');
  const agencyMatch = /^\/agency-services\/([a-z0-9]+(?:-[a-z0-9]+)*)\/interviews\/([a-z0-9][a-z0-9._-]{0,79})$/i.exec(path);
  if (agencyMatch) {
    return {
      mode: 'standalone',
      serviceKey: agencyMatch[1].toLowerCase(),
      programCode: agencyMatch[2].toLowerCase(),
      endpoint: `/api/agency-services/${encodeURIComponent(agencyMatch[1].toLowerCase())}/interviews/${encodeURIComponent(agencyMatch[2].toLowerCase())}`,
    };
  }
  const programMatch = /^\/interviews\/([a-z0-9][a-z0-9_-]{0,31})\/([a-z0-9][a-z0-9._-]{0,79})$/i.exec(path);
  if (programMatch) {
    return {
      mode: 'standalone',
      jurisdictionSlug: programMatch[1].toLowerCase(),
      serviceKey: null,
      programCode: programMatch[2].toLowerCase(),
      endpoint: `/api/interviews/${encodeURIComponent(programMatch[1].toLowerCase())}/${encodeURIComponent(programMatch[2].toLowerCase())}`,
    };
  }
  const unifiedMatch = /^\/interviews\/([a-z0-9][a-z0-9_-]{0,31})$/i.exec(path);
  if (unifiedMatch) {
    return {
      mode: 'unified',
      jurisdictionSlug: unifiedMatch[1].toLowerCase(),
      serviceKey: null,
      programCode: null,
      endpoint: `/api/interviews/${encodeURIComponent(unifiedMatch[1].toLowerCase())}`,
    };
  }
  return null;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(body.message || 'The interview could not be loaded.');
    err.code = body.error || body.code;
    throw err;
  }
  return body;
}

function renderProgramSelector() {
  const container = element('div');
  const label = definition.jurisdictionName || definition.jurisdictionCode;
  const groups = [
    { domain: 'benefits', heading: `${label} benefit programs (confirmed active authority)` },
    { domain: 'tax', heading: `${label} tax preparation and credits (confirmed active authority)` },
  ];
  for (const group of groups) {
    const programs = (definition.availablePrograms ?? []).filter((program) => program.domain === group.domain);
    if (!programs.length) continue;
    const section = element('section', undefined, 'interview-domain-group');
    section.append(element('h3', group.heading));
    const list = element('div', undefined, 'application-program-list');
    for (const program of programs) {
      const optLabel = element('label', undefined, 'application-program-option');
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.name = 'programs';
      checkbox.value = program.code;
      checkbox.checked = selectedPrograms.includes(program.code);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          if (!selectedPrograms.includes(program.code)) selectedPrograms = [...selectedPrograms, program.code];
        } else {
          selectedPrograms = selectedPrograms.filter((code) => code !== program.code);
        }
      });

      const copy = element('span', undefined, 'application-program-copy');
      copy.append(element('strong', program.name));
      copy.append(element('span', program.summary, 'application-help'));

      const meta = element('span', undefined, 'interview-program-meta');
      meta.append(element('span', program.agency.agencyName, `interview-badge${program.domain === 'tax' ? ' interview-badge-tax' : ''}`));
      const ruleText = program.ruleCoverage.totalRuleCount > 0
        ? `${program.ruleCoverage.jurisdictionRuleCount} ${definition.jurisdictionCode} + ${program.ruleCoverage.federalRuleCount} US shared rules`
        : 'Agency-authority intake';
      meta.append(element('span', ruleText));
      copy.append(meta);

      const links = element('span', undefined, 'interview-program-links');
      const standalone = element('a', 'Open standalone interview');
      standalone.href = program.routes.agencyInterview || program.routes.standaloneInterview;
      links.append(standalone);
      copy.append(links);

      optLabel.append(checkbox, copy);
      list.append(optLabel);
    }
    section.append(list);
    container.append(section);
  }

  if ((definition.unresolvedPrograms ?? []).length) {
    const unresolved = element('section', undefined, 'application-unresolved');
    unresolved.append(element('h3', 'Programs not yet connected to an agency workflow'));
    unresolved.append(element('p', 'These programs have open authority reviews in the agency registry and are excluded from agency workflows until confirmed.'));
    const list = element('ul');
    for (const item of definition.unresolvedPrograms) {
      const li = element('li');
      li.append(element('strong', `${item.programCode} (${item.agencyName})`));
      li.append(element('span', ` — ${item.reason}`));
      list.append(li);
    }
    unresolved.append(list);
    container.append(unresolved);
  }

  return container;
}

function renderReviewStep() {
  const container = element('div');
  const label = definition.jurisdictionName || definition.jurisdictionCode;

  if (evaluation?.recommendedPrograms?.length) {
    const rec = element('section', undefined, 'interview-recommendations');
    rec.append(element('h3', `Additional ${label} programs matching your answers`));
    rec.append(element('p', 'Based on your household answers, you may also want to include these active-authority programs:'));
    const list = element('ul');
    for (const item of evaluation.recommendedPrograms) {
      const program = definition.availablePrograms.find((candidate) => candidate.code === item.code);
      if (!program) continue;
      const li = element('li');
      li.append(element('strong', program.name), element('span', ` — ${item.reason}`));
      const addBtn = element('button', 'Add and answer questions', 'secondary interview-inline-action');
      addBtn.type = 'button';
      addBtn.addEventListener('click', () => {
        if (!selectedPrograms.includes(program.code)) {
          selectedPrograms = [...selectedPrograms, program.code];
        }
        evaluation = null;
        step = nextInterviewStep(definition, definition.programSelectionStep, selectedPrograms, 1, answers);
        render();
      });
      li.append(addBtn);
      list.append(li);
    }
    rec.append(list);
    container.append(rec);
  }

  if (evaluation?.programSummaries?.length) {
    const grid = element('div', undefined, 'interview-summary-grid');
    for (const summary of evaluation.programSummaries) {
      const card = element('article', undefined, 'interview-summary-card');
      card.append(element('h4', summary.name));
      card.append(element('p', `Responsible agency: ${summary.agencyName} (${summary.agencyRole.replaceAll('_', ' ')})`));
      const ruleInfo = summary.ruleCoverage.totalRuleCount > 0
        ? `Shared rules linked: ${summary.ruleCoverage.jurisdictionRuleCount} ${definition.jurisdictionCode} and ${summary.ruleCoverage.federalRuleCount} US rules.`
        : 'Uses agency-authority intake questions (no compiled shared rule records installed yet).';
      card.append(element('p', ruleInfo));
      if (summary.notes.length) {
        const notesList = element('ul');
        for (const note of summary.notes) notesList.append(element('li', note));
        card.append(notesList);
      }
      card.append(element('p', summary.determinationNotice, 'application-help'));
      const actions = element('p');
      const agencyLink = element('a', `View ${summary.agencyName} service`);
      agencyLink.href = summary.agencyServiceRoute;
      actions.append(agencyLink);
      if (summary.officialSourceUrl) {
        actions.append(document.createTextNode(' · '));
        const official = element('a', 'Open official agency source');
        official.href = summary.officialSourceUrl;
        official.target = '_blank';
        official.rel = 'noopener noreferrer';
        actions.append(official);
      }
      card.append(actions);
      grid.append(card);
    }
    container.append(grid);
  }

  const review = element('section', undefined, 'application-review');
  review.append(element('h3', 'Reported answers'));
  const dl = element('dl');
  const answered = (definition.fields ?? []).filter((field) =>
    fieldApplies(field, selectedPrograms, answers)
    && answers[field.key] !== undefined
    && String(answers[field.key]).trim() !== '');
  for (const field of answered) {
    dl.append(element('dt', field.label), element('dd', answers[field.key]));
  }
  if (!answered.length) {
    dl.append(element('dt', 'Answers'), element('dd', 'No answers entered yet.'));
  }
  review.append(dl);
  container.append(review);
  return container;
}

async function runEvaluation() {
  busy = true;
  errorMessage = '';
  render();
  try {
    evaluation = await fetchJson(`/api/interviews/${encodeURIComponent(definition.jurisdictionSlug)}/evaluate`, {
      method: 'POST',
      body: JSON.stringify({
        mode: definition.mode,
        ...(definition.programCode ? { programCode: definition.programCode } : {}),
        ...(definition.serviceKey ? { serviceKey: definition.serviceKey } : {}),
        selectedPrograms,
        answers,
      }),
    });
  } catch (err) {
    errorMessage = err.message;
  } finally {
    busy = false;
    render();
  }
}

function render() {
  root.replaceChildren();
  statusNode.textContent = '';

  if (errorMessage) {
    const alert = element('div', undefined, 'application-error');
    alert.setAttribute('role', 'alert');
    alert.append(element('p', errorMessage));
    root.append(alert);
  }

  if (!definition) return;

  if (definition.mode === 'standalone' && definition.program) {
    const bar = element('div', undefined, 'interview-authority-bar');
    bar.append(element('strong', `Confirmed authority: ${definition.program.agency.agencyName}`));
    bar.append(element('span', `Role: ${definition.program.agency.agencyRole.replaceAll('_', ' ')}`));
    const serviceLink = element('a', 'View agency service');
    serviceLink.href = definition.program.routes.agencyService;
    bar.append(serviceLink);
    const unifiedLink = element('a', 'Switch to unified benefits & tax interview');
    unifiedLink.href = `/interviews/${encodeURIComponent(definition.jurisdictionSlug)}`;
    bar.append(unifiedLink);
    root.append(bar);
  }

  const steps = definition.steps;
  const finalStep = steps.length - 1;
  const progress = element('div', undefined, 'application-progress');
  progress.append(element('span', `Step ${step + 1} of ${steps.length}: ${steps[step]}`));
  const bar = element('progress');
  bar.max = steps.length;
  bar.value = step + 1;
  bar.setAttribute('aria-label', 'Interview progress');
  progress.append(bar);

  const card = element('section', undefined, 'application-card');
  const heading = element('h2', steps[step]);
  heading.id = 'interview-step-heading';
  heading.tabIndex = -1;
  card.append(progress, heading);

  const form = element('form');
  if (step === definition.programSelectionStep) {
    card.append(element('p', 'Select one or more benefit or tax programs. Follow-up questions adapt automatically based on your answers.'));
    card.append(renderProgramSelector());
  } else if (step === finalStep) {
    card.append(renderReviewStep());
  } else {
    const grid = element('div', undefined, 'application-fields-grid');
    const visible = interviewFieldsAtStep(definition, step, selectedPrograms, answers);
    if (!visible.length) {
      grid.append(element('p', 'No additional questions apply on this step based on your prior answers.'));
    }
    for (const field of visible) {
      const control = fieldControl(field, answers[field.key], 'interview');
      const syncValue = () => {
        const val = control.input.value.trim();
        if (val !== '') answers = { ...answers, [field.key]: val };
        else {
          const next = { ...answers };
          delete next[field.key];
          answers = next;
        }
        const afterVisible = interviewFieldsAtStep(definition, step, selectedPrograms, answers);
        const beforeKeys = visible.map((item) => item.key).join(',');
        const afterKeys = afterVisible.map((item) => item.key).join(',');
        if (beforeKeys !== afterKeys) {
          const activeId = document.activeElement?.id;
          render();
          if (activeId) document.getElementById(activeId)?.focus();
        }
      };
      control.input.addEventListener('change', syncValue);
      control.input.addEventListener('input', () => {
        const val = control.input.value.trim();
        if (val !== '') answers = { ...answers, [field.key]: val };
        else {
          const next = { ...answers };
          delete next[field.key];
          answers = next;
        }
      });
      grid.append(control.wrapper);
    }
    card.append(grid);
  }

  const actions = element('div', undefined, 'application-actions');
  const back = element('button', 'Back', 'secondary');
  back.type = 'button';
  back.disabled = step === 0 || busy;
  back.addEventListener('click', () => {
    errorMessage = '';
    step = nextInterviewStep(definition, step, selectedPrograms, -1, answers);
    render();
  });
  actions.append(back);

  if (step < finalStep) {
    const next = element('button', 'Continue');
    next.type = 'submit';
    next.disabled = busy;
    actions.append(next);
  } else {
    const refresh = element('button', busy ? 'Updating summary…' : 'Refresh summary');
    refresh.type = 'button';
    refresh.disabled = busy;
    refresh.addEventListener('click', () => void runEvaluation());
    const print = element('button', 'Print summary', 'secondary');
    print.type = 'button';
    print.addEventListener('click', () => window.print());
    actions.append(refresh, print);
  }
  card.append(actions);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (step === definition.programSelectionStep && !selectedPrograms.length) {
      errorMessage = 'Choose at least one benefit or tax program to continue.';
      render();
      return;
    }
    errorMessage = '';
    const nextStep = nextInterviewStep(definition, step, selectedPrograms, 1, answers);
    step = nextStep;
    if (step === finalStep) {
      void runEvaluation();
    } else {
      render();
    }
  });

  form.append(card);
  root.append(form);
}

async function load() {
  const route = parseRoute();
  if (!route) {
    titleNode.textContent = 'Interview unavailable';
    errorMessage = 'No jurisdiction or agency program was specified.';
    render();
    return;
  }
  statusNode.textContent = 'Loading interview rules…';
  try {
    definition = await fetchJson(route.endpoint);
    selectedPrograms = [...(definition.defaultSelectedPrograms ?? [])];
    const label = definition.jurisdictionName || definition.jurisdictionCode;
    document.title = definition.title;
    bannerTitleNode.textContent = `${label} Benefits & Tax Interviews`;
    unifiedNavNode.href = `/interviews/${encodeURIComponent(definition.jurisdictionSlug)}`;
    unifiedNavNode.textContent = `Unified ${label} interview`;
    titleNode.textContent = definition.title;
    subtitleNode.textContent = definition.subtitle;
    kickerNode.textContent = definition.mode === 'standalone'
      ? `${label} standalone interview · ${definition.program.agency.agencyName}`
      : `${label} unified benefits & tax interview`;
    render();
  } catch (err) {
    titleNode.textContent = 'Interview unavailable';
    subtitleNode.textContent = '';
    errorMessage = err.message;
    render();
  }
}

load();
