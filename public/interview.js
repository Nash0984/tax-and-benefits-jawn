import { programName } from './program-names.js';
import { fieldApplies, interviewFieldsAtStep, nextInterviewStep } from './application-navigation.js';
import { element, fieldControl } from './application-view.js';
import { installWorkspaceDestinations } from './workspaceNavigation.js';

const bannerTitleNode = document.querySelector('#interview-banner-title');
const unifiedNavNode = document.querySelector('#interview-unified-nav');
const titleNode = document.querySelector('#interview-title');
const kickerNode = document.querySelector('#interview-kicker');
const subtitleNode = document.querySelector('#interview-subtitle');
const statusNode = document.querySelector('#interview-status');
const root = document.querySelector('#interview-content');

const AUTOSAVE_DELAY_MS = 600;

let activeRoute = null;
let definition = null;
let selectedPrograms = [];
let answers = {};
let step = 0;
let evaluation = null;
let errorMessage = '';
let statusMessage = '';
let busy = false;

let draftMeta = null;
let resumedNotice = false;
let draftConflict = false;
let draftState = 'idle'; // 'idle' | 'saving' | 'saved' | 'error'
let autosaveTimer = null;
let savePromise = null;
let saveQueued = false;
let draftEpoch = 0;
let draftBarNode = null;

function trimTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return value.slice(0, end);
}

function parseRoute() {
  const path = trimTrailingSlashes(window.location.pathname);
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
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(body.message || 'The interview could not be loaded.');
    err.code = body.error || body.code;
    err.status = response.status;
    throw err;
  }
  return body;
}

function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function formatDateTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

const unreviewedText = (ruleCoverage) => {
  const parts = [
    ruleCoverage?.unreviewedRuleCount ? `${ruleCoverage.unreviewedRuleCount} not yet reviewed` : null,
    ruleCoverage?.appSettingCount ? `${ruleCoverage.appSettingCount} app ${ruleCoverage.appSettingCount === 1 ? 'setting' : 'settings'} no law sets` : null,
  ].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
};

function ruleCitationDisclosure(ruleCoverage) {
  const citations = ruleCoverage?.citations ?? [];
  if (!citations.length) return null;
  const disclosure = element('details', undefined, 'disclosure');
  disclosure.append(element('summary', `View ${citations.length} shared-rule citations`));
  const list = element('ul', undefined, 'history');
  for (const citation of citations) {
    const item = element('li');
    const title = citation.citation || 'Official program source';
    let sourceUrl;
    try {
      sourceUrl = new URL(citation.url);
    } catch {
      sourceUrl = null;
    }
    if (sourceUrl?.protocol === 'https:' && sourceUrl.hostname && !sourceUrl.username && !sourceUrl.password) {
      const link = element('a', title);
      link.href = sourceUrl.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      item.append(link);
    } else {
      item.append(element('span', title));
    }
    if (citation.locator) item.append(element('span', citation.locator));
    list.append(item);
  }
  disclosure.append(list);
  return disclosure;
}

function hasProgressToClear() {
  if (draftMeta) return true;
  if (step > 0) return true;
  if (Object.keys(answers).length > 0) return true;
  if (definition?.mode === 'unified' && selectedPrograms.length > 0) return true;
  return false;
}

function cancelAutosave() {
  if (autosaveTimer !== null) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }
}

function scheduleAutosave() {
  if (!activeRoute || !definition || draftConflict) return;
  cancelAutosave();
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    void persistDraft();
  }, AUTOSAVE_DELAY_MS);
}

async function persistDraft({ forceNewVersion = false, announce = false } = {}) {
  if (!activeRoute || !definition) return false;
  cancelAutosave();

  if (savePromise) {
    saveQueued = true;
    await savePromise;
    if (forceNewVersion || announce) {
      return persistDraft({ forceNewVersion, announce });
    }
    return true;
  }

  const epoch = draftEpoch;
  draftState = 'saving';
  updateDraftBar();

  const run = async () => {
    try {
      const payload = {
        selectedPrograms: definition.mode === 'standalone' ? [definition.programCode] : selectedPrograms,
        answers,
        step,
        ...(draftMeta?.version && !forceNewVersion ? { version: draftMeta.version } : {}),
      };
      const result = await fetchJson(`${activeRoute.endpoint}/draft`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (epoch !== draftEpoch) return false;
      draftMeta = {
        id: result.draft.id,
        version: result.draft.version,
        updatedAt: result.draft.updatedAt,
        expiresAt: result.draft.expiresAt,
      };
      draftConflict = false;
      draftState = 'saved';
      if (announce) {
        statusMessage = `Progress saved. Saved answers expire automatically on ${formatDate(draftMeta.expiresAt)}.`;
        statusNode.textContent = statusMessage;
      }
      updateDraftBar();
      return true;
    } catch (err) {
      if (epoch !== draftEpoch) return false;
      draftState = 'error';
      if (err.status === 409 || err.code === 'interview_draft_changed') {
        draftConflict = true;
      }
      errorMessage = err.message;
      render();
      return false;
    } finally {
      savePromise = null;
      if (saveQueued && epoch === draftEpoch && !draftConflict) {
        saveQueued = false;
        void persistDraft();
      } else {
        saveQueued = false;
      }
    }
  };

  savePromise = run();
  return savePromise;
}

async function clearSavedDraft() {
  if (!activeRoute || !definition) return;
  cancelAutosave();
  draftEpoch += 1;
  saveQueued = false;
  busy = true;
  errorMessage = '';
  draftConflict = false;
  render();
  try {
    if (draftMeta) {
      await fetchJson(`${activeRoute.endpoint}/draft`, { method: 'DELETE' });
    }
    draftMeta = null;
    resumedNotice = false;
    draftState = 'idle';
    answers = {};
    selectedPrograms = [...(definition.defaultSelectedPrograms ?? [])];
    step = 0;
    evaluation = null;
    statusMessage = 'Saved answers cleared.';
  } catch (err) {
    errorMessage = err.message;
  } finally {
    busy = false;
    render();
  }
}

function buildDraftBar() {
  const bar = element('section', undefined, 'interview-draft-bar');
  bar.setAttribute('aria-label', 'Saved progress');

  const copy = element('div', undefined, 'interview-draft-copy');
  if (draftState === 'saving') {
    copy.append(element('strong', 'Saving progress…'));
  } else if (draftMeta) {
    const label = resumedNotice ? 'Resumed saved draft' : 'Saved in this browser';
    copy.append(element('strong', label));
    const detailParts = [];
    if (draftMeta.updatedAt) detailParts.push(`Last saved ${formatDateTime(draftMeta.updatedAt)}`);
    if (draftMeta.expiresAt) detailParts.push(`Expires automatically on ${formatDate(draftMeta.expiresAt)}`);
    if (detailParts.length) {
      copy.append(element('span', detailParts.join(' · '), 'interview-draft-meta'));
    }
  } else {
    copy.append(element('strong', 'No account required'));
    copy.append(
      element(
        'span',
        'Answers are saved temporarily in this browser and expire automatically after 14 days.',
        'interview-draft-meta',
      ),
    );
  }

  const controls = element('div', undefined, 'interview-draft-actions');
  const saveBtn = element('button', draftState === 'saving' ? 'Saving…' : 'Save progress', 'secondary interview-draft-btn');
  saveBtn.type = 'button';
  saveBtn.disabled = busy || draftState === 'saving';
  saveBtn.addEventListener('click', () => {
    resumedNotice = false;
    errorMessage = '';
    void persistDraft({ announce: true });
  });
  controls.append(saveBtn);

  if (hasProgressToClear()) {
    const clearBtn = element('button', 'Clear saved answers', 'secondary interview-draft-btn interview-clear-btn');
    clearBtn.type = 'button';
    clearBtn.disabled = busy;
    clearBtn.addEventListener('click', () => {
      void clearSavedDraft();
    });
    controls.append(clearBtn);
  }

  bar.append(copy, controls);
  return bar;
}

function updateDraftBar() {
  if (!draftBarNode || !draftBarNode.parentNode) return;
  const nextBar = buildDraftBar();
  draftBarNode.replaceWith(nextBar);
  draftBarNode = nextBar;
}

function renderProgramSelector() {
  const container = element('div');
  const label = definition.jurisdictionName || definition.jurisdictionCode;
  const groups = [
    { domain: 'benefits', heading: `${label} benefit programs` },
    { domain: 'tax', heading: `${label} tax preparation and credits` },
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
        resumedNotice = false;
        scheduleAutosave();
        updateDraftBar();
      });

      const copy = element('span', undefined, 'application-program-copy');
      copy.append(element('strong', program.name));
      copy.append(element('span', program.summary, 'application-help'));

      const meta = element('span', undefined, 'interview-program-meta');
      meta.append(element('span', program.agency.agencyName, `interview-badge${program.domain === 'tax' ? ' interview-badge-tax' : ''}`));
      const ruleText = program.ruleCoverage.totalRuleCount > 0
        ? `${program.ruleCoverage.jurisdictionRuleCount} ${definition.jurisdictionCode} + ${program.ruleCoverage.federalRuleCount} US shared rules${unreviewedText(program.ruleCoverage)}`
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
    const unresolved = element('details', undefined, 'interview-notice-collapse interview-unresolved-collapse');
    const summary = element(
      'summary',
      `Programs not yet connected to an agency workflow (${definition.unresolvedPrograms.length})`,
    );
    unresolved.append(summary);
    unresolved.append(element('p', 'These programs have open authority reviews in the agency registry and are excluded from agency workflows until confirmed.'));
    const list = element('ul');
    for (const item of definition.unresolvedPrograms) {
      const li = element('li');
      li.append(element('strong', `${programName(item.programCode)} (${item.agencyName})`));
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
        resumedNotice = false;
        step = nextInterviewStep(definition, definition.programSelectionStep, selectedPrograms, 1, answers);
        render();
        void persistDraft();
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
        ? `Shared rules linked: ${summary.ruleCoverage.jurisdictionRuleCount} ${definition.jurisdictionCode} and ${summary.ruleCoverage.federalRuleCount} US rules${unreviewedText(summary.ruleCoverage)}.`
        : 'Uses agency-authority intake questions (no compiled shared rule records installed yet).';
      card.append(element('p', ruleInfo));
      const citations = ruleCitationDisclosure(summary.ruleCoverage);
      if (citations) card.append(citations);
      if (summary.notes.length) {
        const notesList = element('ul');
        for (const note of summary.notes) notesList.append(element('li', note));
        card.append(notesList);
      }
      card.append(element('p', summary.determinationNotice, 'interview-fine-print'));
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
  statusNode.textContent = statusMessage;

  if (errorMessage) {
    const alert = element('div', undefined, 'application-error');
    alert.setAttribute('role', 'alert');
    alert.append(element('p', errorMessage));
    if (draftConflict) {
      const conflictActions = element('div', undefined, 'interview-error-actions');
      const reloadBtn = element('button', 'Reload saved draft', 'secondary');
      reloadBtn.type = 'button';
      reloadBtn.addEventListener('click', () => {
        draftConflict = false;
        errorMessage = '';
        void load();
      });
      const keepMineBtn = element('button', 'Keep my current answers');
      keepMineBtn.type = 'button';
      keepMineBtn.addEventListener('click', () => {
        draftConflict = false;
        errorMessage = '';
        void persistDraft({ forceNewVersion: true, announce: true });
      });
      conflictActions.append(reloadBtn, keepMineBtn);
      alert.append(conflictActions);
    } else if (draftState === 'error' && definition) {
      const retryBtn = element('button', 'Retry save', 'secondary');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => {
        errorMessage = '';
        void persistDraft({ announce: true });
      });
      alert.append(retryBtn);
    }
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

  draftBarNode = buildDraftBar();
  root.append(draftBarNode);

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
        resumedNotice = false;
        scheduleAutosave();
        const afterVisible = interviewFieldsAtStep(definition, step, selectedPrograms, answers);
        const beforeKeys = visible.map((item) => item.key).join(',');
        const afterKeys = afterVisible.map((item) => item.key).join(',');
        if (beforeKeys !== afterKeys) {
          const activeId = document.activeElement?.id;
          render();
          if (activeId) document.getElementById(activeId)?.focus();
        } else {
          updateDraftBar();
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
        resumedNotice = false;
        scheduleAutosave();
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
    resumedNotice = false;
    step = nextInterviewStep(definition, step, selectedPrograms, -1, answers);
    render();
    void persistDraft();
  });
  actions.append(back);

  if (step < finalStep) {
    const next = element('button', 'Save and continue');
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
    resumedNotice = false;
    const nextStep = nextInterviewStep(definition, step, selectedPrograms, 1, answers);
    step = nextStep;
    void persistDraft();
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
  fetch('/api/session', { credentials: 'same-origin' })
    .then((response) => (response.ok ? response.json() : {}))
    .catch(() => ({}))
    .then((session) => {
      installWorkspaceDestinations(document.querySelector('.banner-tools'), session || {});
    });
  activeRoute = parseRoute();
  if (!activeRoute) {
    titleNode.textContent = 'Interview unavailable';
    errorMessage = 'No jurisdiction or agency program was specified.';
    render();
    return;
  }
  statusNode.textContent = 'Loading interview rules…';
  try {
    definition = await fetchJson(activeRoute.endpoint);
    const saved = definition.draft ?? null;
    if (saved) {
      selectedPrograms = definition.mode === 'standalone'
        ? [definition.programCode]
        : [...(saved.selectedPrograms ?? [])];
      answers = { ...(saved.answers ?? {}) };
      step = Math.min(Math.max(0, saved.step ?? 0), Math.max(0, definition.steps.length - 1));
      draftMeta = {
        id: saved.id,
        version: saved.version,
        updatedAt: saved.updatedAt,
        expiresAt: saved.expiresAt,
      };
      resumedNotice = true;
      draftState = 'saved';
      statusMessage = `Resumed your saved interview draft. Saved answers expire automatically on ${formatDate(saved.expiresAt)}.`;
    } else {
      selectedPrograms = [...(definition.defaultSelectedPrograms ?? [])];
      answers = {};
      step = 0;
      draftMeta = null;
      resumedNotice = false;
      draftState = 'idle';
      statusMessage = '';
    }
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
    if (saved && step === definition.steps.length - 1) {
      void runEvaluation();
    }
  } catch (err) {
    titleNode.textContent = 'Interview unavailable';
    subtitleNode.textContent = '';
    errorMessage = err.message;
    render();
  }
}

load();
