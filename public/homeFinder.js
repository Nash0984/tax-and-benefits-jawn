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
      const tags = [];
      if (state.hasAdaptiveInterview) tags.push('interactive interview');
      if (state.hasSnapIncomeTable) tags.push('SNAP income table');
      const label = tags.length ? `${state.name} (${tags.join(' + ')})` : state.name;
      stateSelect.append(el('option', { value: state.code }, label));
    }
    if (defaultStateCode && [...stateSelect.options].some((opt) => opt.value === defaultStateCode)) {
      stateSelect.value = defaultStateCode;
    }
  } catch {
    stateSelect.replaceChildren(el('option', { value: '' }, 'State list unavailable — try refreshing'));
    submitButton.disabled = true;
    return;
  }

  function renderResults(data) {
    const snap = data.snapScreen;
    const snapCard = snap?.available
      ? el('article', { class: `finder-result-card ${snap.withinLimit ? 'finder-card-good' : 'finder-card-warn'}` },
        el('div', { class: 'finder-card-head' },
          el('span', { class: `finder-pill ${snap.withinLimit ? 'finder-pill-good' : 'finder-pill-warn'}` },
            snap.withinLimit ? 'Within published SNAP limit' : 'Above published SNAP limit'),
          el('span', { class: 'finder-meta' }, `Effective ${snap.effectiveFrom}`)),
        el('h3', {}, `${data.stateName} SNAP gross monthly income check`),
        el('p', { class: 'finder-figure' },
          `${money(snap.incomeLimit)} / month `,
          el('span', {}, `limit for a household of ${snap.householdSize} (you entered ${money(snap.grossMonthlyIncome)}).`)),
        snap.notes ? el('p', { class: 'finder-note' }, snap.notes) : null,
        snap.sources?.length
          ? el('ul', { class: 'finder-source-list' }, ...snap.sources.map((src) => {
            const href = safeHttpsUrl(src.url);
            return href
              ? el('li', {}, el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, `${src.title} (official source)`))
              : null;
          }))
          : null)
      : el('article', { class: 'finder-result-card' },
        el('span', { class: 'finder-pill finder-pill-neutral' }, 'No dated SNAP table loaded'),
        el('h3', {}, `${data.stateName} SNAP income check`),
        el('p', { class: 'finder-note' }, snap?.reason || 'No dated income table is loaded for this state yet.'));

    const interview = data.adaptiveInterview;
    const interviewCard = interview?.available
      ? el('article', { class: 'finder-result-card finder-card-highlight' },
        el('span', { class: 'finder-pill finder-pill-good' }, 'Interactive interview ready'),
        el('h3', {}, interview.title),
        interview.recommendedPrograms?.length
          ? el('ul', { class: 'finder-match-list' }, ...interview.recommendedPrograms.map((item) =>
            el('li', {},
              el('strong', {}, item.name),
              el('span', {}, ` — ${item.reason}`))))
          : el('p', { class: 'finder-note' }, 'Answer full household questions to check all covered benefit and tax programs.'),
        el('a', { class: 'action-primary finder-cta', href: interview.interviewRoute }, 'Start full adaptive interview →'))
      : el('article', { class: 'finder-result-card' },
        el('span', { class: 'finder-pill finder-pill-neutral' }, `${data.coveredProgramFamilies.length} program rule families mapped`),
        el('h3', {}, `Program rules tracked in ${data.stateName}`),
        data.coveredProgramFamilies.length
          ? el('ul', { class: 'finder-tag-list' }, ...data.coveredProgramFamilies.map((family) =>
            el('li', {}, family.name)))
          : el('p', { class: 'finder-note' }, 'Browse the full program directory to explore federal and state options.'),
        el('a', { class: 'action-secondary finder-cta', href: data.directoryUrl }, `Browse ${data.stateName} in the directory →`));

    const listings = (data.matchedListings || []).slice(0, 6);
    const listingsBlock = listings.length
      ? el('section', { class: 'finder-listings' },
        el('div', { class: 'finder-listings-head' },
          el('h3', {}, `Official next steps in ${data.stateName}`),
          el('a', { class: 'text-link', href: data.directoryUrl }, `See all ${data.matchedListings.length} listings →`)),
        el('div', { class: 'finder-listing-grid' }, ...listings.map((item) => {
          const href = safeHttpsUrl(item.actionUrl);
          return el('article', { class: 'finder-listing-card' },
            el('span', { class: 'finder-listing-cat' }, item.category),
            el('h4', {}, item.name),
            el('p', {}, item.summary),
            href ? el('a', { class: 'text-link', href, target: '_blank', rel: 'noopener noreferrer' }, `${item.actionLabel} ↗`) : null);
        })))
      : null;

    const resetButton = el('button', {
      type: 'button',
      class: 'action-secondary finder-reset',
      onclick: () => {
        resultsSection.hidden = true;
        stateSelect.focus();
      },
    }, 'Change answers');

    const title = el('h2', { id: 'finder-results-title', tabindex: '-1' },
      `Your results for ${data.stateName}`);

    resultsBody.replaceChildren(
      el('div', { class: 'finder-results-header' },
        el('div', {},
          el('p', { class: 'eyebrow' }, `Household of ${data.householdSize} · ${money(data.grossMonthlyIncome)}/month gross income`),
          title),
        resetButton),
      el('div', { class: 'finder-results-grid' }, snapCard, interviewCard),
      listingsBlock,
      el('p', { class: 'finder-disclaimer' }, data.disclaimer),
    );
    resultsSection.hidden = false;
    resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    requestAnimationFrame(() => title.focus({ preventScroll: true }));
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError('');
    if (!stateSelect.value) {
      showError('Choose a state or District of Columbia first.');
      stateSelect.focus();
      return;
    }
    submitButton.disabled = true;
    const originalLabel = submitButton.textContent;
    submitButton.textContent = 'Checking programs…';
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
