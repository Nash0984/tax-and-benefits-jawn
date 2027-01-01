function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function money(amount) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);
}

function safeHttpsUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}

export async function initializeHomeFinder({ defaultStateCode = '' } = {}) {
  const form = document.getElementById('eligibility-finder-form');
  const stateSelect = document.getElementById('finder-state');
  const householdInput = document.getElementById('finder-household-size');
  const incomeInput = document.getElementById('finder-monthly-income');
  const childCheck = document.getElementById('finder-child-under-5');
  const olderCheck = document.getElementById('finder-older-disability');
  const unemployedCheck = document.getElementById('finder-not-employed');
  const housingCheck = document.getElementById('finder-housing');
  const submitButton = document.getElementById('finder-submit');
  const errorNode = document.getElementById('finder-error');
  const resultsSection = document.getElementById('finder-results');
  const resultsBody = document.getElementById('finder-results-body');
  if (!form || !stateSelect || !resultsSection || !resultsBody) return;

  const showError = (message) => {
    errorNode.textContent = message;
    errorNode.hidden = !message;
  };

  try {
    const response = await fetch('/api/finder/options', { credentials: 'same-origin', headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error('Could not load states.');
    const data = await response.json();
    stateSelect.replaceChildren(el('option', { value: '' }, 'Choose your state or area'));
    for (const state of data.states || []) {
      stateSelect.append(el('option', { value: state.code }, state.name));
    }
    if (defaultStateCode && [...stateSelect.options].some((opt) => opt.value === defaultStateCode)) {
      stateSelect.value = defaultStateCode;
    }
  } catch {
    stateSelect.replaceChildren(el('option', { value: '' }, 'The list did not load. Refresh the page.'));
    submitButton.disabled = true;
    return;
  }

  function renderResults(data) {
    const snap = data.snapScreen;
    const sources = (snap?.sources ?? []).map((source) => ({ ...source, href: safeHttpsUrl(source.url) })).filter(({ href }) => href);
    const snapAnswer = snap?.available
      ? el('div', { class: `finder-answer${snap.withinLimit ? ' finder-answer-good' : ''}` },
        el('strong', {}, snap.withinLimit ? 'Your income is under the SNAP food limit.' : 'Your income is over the SNAP food limit.'),
        el('p', {}, `The limit is ${money(snap.incomeLimit)} a month for ${snap.householdSize} ${snap.householdSize === 1 ? 'person' : 'people'}. You entered ${money(snap.grossMonthlyIncome)}.`),
        el('details', {}, el('summary', {}, 'Where this limit comes from'),
          el('p', {}, `In effect since ${snap.effectiveFrom}.`),
          snap.notes ? el('p', {}, snap.notes) : null,
          sources.map((source) => el('p', {}, el('a', { href: source.href, target: '_blank', rel: 'noopener noreferrer' }, `${source.title} (new tab)`)))))
      : el('div', { class: 'finder-answer' },
        el('strong', {}, `We don’t have a SNAP food limit for ${data.stateName} yet.`),
        el('p', {}, 'You can still apply. The agency will check your income.'));

    const task = (href, title, text, outside = false) => el('li', {},
      el('a', { class: 'task', href, ...(outside ? { target: '_blank', rel: 'noopener noreferrer' } : {}) },
        el('strong', {}, title), el('span', {}, text)));
    const interview = data.adaptiveInterview;
    const matches = interview?.available ? interview.recommendedPrograms ?? [] : [];
    const next = el('section', {}, el('h3', {}, 'Do next'), el('ul', { class: 'tasks' },
      interview?.available ? task(interview.interviewRoute, 'Answer more questions', 'Check every benefit and tax credit.') : null,
      task(data.directoryUrl, `All programs in ${data.stateName}`, 'See who runs each one.')));
    const matchList = matches.length
      ? el('section', {}, el('h3', {}, 'You may also fit'), el('ul', { class: 'finder-matches' },
        matches.map((item) => el('li', {}, el('strong', {}, item.name)))))
      : null;

    const listings = (data.matchedListings || []).map((item) => ({ ...item, href: safeHttpsUrl(item.actionUrl) })).filter(({ href }) => href).slice(0, 6);
    const listingsBlock = listings.length
      ? el('section', {}, el('h3', {}, 'Apply with the agency'),
        el('ul', { class: 'tasks' }, listings.map((item) => task(item.href, item.name, item.actionLabel, true))))
      : null;

    const resetButton = el('button', {
      type: 'button',
      class: 'usa-button usa-button--outline finder-reset',
      onclick: () => {
        resultsSection.hidden = true;
        stateSelect.focus();
      },
    }, 'Change answers');

    const title = el('h2', { id: 'finder-results-title', tabindex: '-1' },
      `Your results for ${data.stateName}`);

    resultsBody.replaceChildren(...[
      el('div', { class: 'finder-results-header' }, title, resetButton),
      snapAnswer, matchList, next, listingsBlock,
      el('p', { class: 'finder-note' }, 'This is not a decision. The agency decides.'),
    ].filter(Boolean));
    resultsSection.hidden = false;
    resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    requestAnimationFrame(() => title.focus({ preventScroll: true }));
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError('');
    if (!stateSelect.value) {
      showError('Choose your state or area.');
      stateSelect.focus();
      return;
    }
    submitButton.disabled = true;
    const originalLabel = submitButton.textContent;
    submitButton.textContent = 'Checking…';
    try {
      const response = await fetch('/api/finder/screen', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          stateCode: stateSelect.value,
          householdSize: Number(householdInput.value),
          grossMonthlyIncome: Number(incomeInput.value),
          hasChildUnderFive: childCheck.checked,
          hasOlderAdultOrDisability: olderCheck.checked,
          employmentStatus: unemployedCheck.checked ? 'Not employed' : 'Employed',
          housingType: housingCheck.checked ? 'Rent' : 'Live with others',
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.message || 'Could not run the eligibility check.');
      renderResults(payload);
    } catch (error) {
      showError(error.message || 'Could not run the eligibility check. Try again.');
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = originalLabel;
    }
  });
}
