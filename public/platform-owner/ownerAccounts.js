import { api, h } from '/shared.js';
import { notice, text } from './ui.js';

function contactLabel(identity) {
  const contact = identity?.primaryContact;
  if (!contact || typeof contact.value !== 'string') return 'No primary contact on file';
  return contact.value;
}

function identityName(identity) {
  return text(identity?.displayName, 'Clerk identity unavailable');
}

export function ownerAccountsSection() {
  const state = {
    owners: [],
    maximumOwners: 3,
    candidates: [],
    moreMatchesPossible: false,
    pendingGrantId: null,
    pendingRemovalId: null,
    busy: false,
  };
  const ownerCount = h('span', { class: 'owner-count', id: 'owner-account-count' });
  const status = h('div', { class: 'owner-form-status', id: 'owner-account-status', role: 'status', 'aria-live': 'polite' });
  const ownerList = h('ul', { class: 'owner-account-list', 'aria-label': 'Platform owner accounts' });
  const candidateList = h('ul', { class: 'owner-account-list', 'aria-label': 'Matching Clerk identities' });
  const candidateResults = h('section', {
    class: 'owner-account-results',
    'aria-labelledby': 'owner-account-results-title',
    hidden: true,
  },
    h('h3', { id: 'owner-account-results-title' }, 'Matching identities'),
    candidateList);
  const search = h('input', {
    class: 'input input-wide',
    id: 'owner-account-search',
    name: 'query',
    type: 'search',
    autocomplete: 'off',
    minlength: 2,
    maxlength: 120,
    'aria-describedby': 'owner-account-search-hint owner-account-status',
    required: true,
  });
  const searchButton = h('button', { class: 'button', type: 'submit' }, 'Search Clerk accounts');

  function setStatus(message, kind = 'info') {
    status.replaceChildren(message ? notice(message, kind === 'error' ? 'error' : 'success') : null);
  }

  function renderOwners() {
    ownerCount.textContent = `${state.owners.length} of ${state.maximumOwners} accounts`;
    ownerList.replaceChildren(...state.owners.map((owner) => {
      const identity = owner.identity;
      const fields = h('div', { class: 'owner-account-identity' },
        h('strong', {}, identityName(identity)),
        h('span', {}, contactLabel(identity)),
        h('span', { class: 'owner-account-role' }, owner.isInitialOwner ? 'Initial platform owner' : 'Platform owner'));
      if (!identity) fields.append(h('span', { class: 'owner-account-state' }, 'Clerk profile unavailable; access remains recorded.'));
      else if (identity.banned || identity.locked) {
        fields.append(h('span', { class: 'owner-account-state' }, 'Clerk sign-in is currently blocked.'));
      }
      const item = h('li', { class: 'owner-account-row' }, fields);
      if (!owner.isInitialOwner) {
        const actions = h('div', { class: 'owner-account-actions' });
        if (state.pendingRemovalId === owner.id) {
          actions.append(
            h('span', { class: 'owner-account-confirmation' }, `Remove ${identityName(identity)} from platform-owner access?`),
            h('button', {
              type: 'button',
              class: 'button button-danger',
              disabled: state.busy,
              onclick: () => removeOwner(owner.id),
            }, 'Confirm removal'),
            h('button', {
              type: 'button',
              class: 'button button-secondary',
              disabled: state.busy,
              onclick: () => { state.pendingRemovalId = null; renderOwners(); },
            }, 'Keep access'),
          );
        } else {
          actions.append(h('button', {
            type: 'button',
            class: 'button button-secondary',
            disabled: state.busy,
            'aria-label': `Remove platform-owner access for ${identityName(identity)}`,
            onclick: () => { state.pendingRemovalId = owner.id; renderOwners(); },
          }, 'Remove access'));
        }
        item.append(actions);
      }
      return item;
    }));
  }

  function renderCandidates() {
    candidateResults.hidden = state.candidates.length === 0;
    candidateList.replaceChildren(...state.candidates.map((identity) => {
      const item = h('li', { class: 'owner-account-row' },
        h('div', { class: 'owner-account-identity' },
          h('strong', {}, identityName(identity)),
          h('span', {}, contactLabel(identity)),
          identity.banned || identity.locked
            ? h('span', { class: 'owner-account-state' }, 'Cannot be granted access while Clerk sign-in is blocked.')
            : null));
      const actions = h('div', { class: 'owner-account-actions' });
      if (identity.banned || identity.locked) {
        actions.append(h('button', { type: 'button', class: 'button button-secondary', disabled: true }, 'Unavailable'));
      } else if (state.pendingGrantId === identity.id) {
        actions.append(
          h('span', { class: 'owner-account-confirmation' },
            'This grants platform-wide access, including agency casework. Only you, the initial owner, can revoke it.'),
          h('button', {
            type: 'button',
            class: 'button',
            disabled: state.busy,
            onclick: () => grantOwner(identity.id),
          }, 'Confirm owner access'),
          h('button', {
            type: 'button',
            class: 'button button-secondary',
            disabled: state.busy,
            onclick: () => { state.pendingGrantId = null; renderCandidates(); },
          }, 'Cancel'),
        );
      } else {
        actions.append(h('button', {
          type: 'button',
          class: 'button button-secondary',
          disabled: state.busy || state.owners.length >= state.maximumOwners,
          'aria-label': `Grant platform-owner access to ${identityName(identity)}`,
          onclick: () => { state.pendingGrantId = identity.id; renderCandidates(); },
        }, state.owners.length >= state.maximumOwners ? 'Three accounts already active' : 'Grant owner access'));
      }
      item.append(actions);
      return item;
    }));
    const moreMatches = candidateResults.querySelector('.owner-more-matches');
    if (moreMatches) moreMatches.remove();
    if (state.moreMatchesPossible) {
      candidateResults.append(h('p', { class: 'owner-more-matches' },
        'There are more matches. Refine the search to find the intended identity.'));
    }
  }

  async function loadOwners() {
    state.busy = true;
    ownerList.setAttribute('aria-busy', 'true');
    try {
      const result = await api('/api/platform/owners');
      if (!Array.isArray(result?.owners) || !Number.isInteger(result.maximumOwners)) {
        throw new Error('The owner account list was incomplete.');
      }
      state.owners = result.owners;
      state.maximumOwners = result.maximumOwners;
      renderOwners();
    } catch (error) {
      ownerList.replaceChildren(h('li', { class: 'owner-account-error' },
        h('strong', {}, 'Owner accounts could not be loaded'),
        h('span', {}, error.message || 'Try again to load the current owner list.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => loadOwners() }, 'Retry')));
    } finally {
      state.busy = false;
      ownerList.setAttribute('aria-busy', 'false');
    }
  }

  async function grantOwner(clerkUserId) {
    state.busy = true;
    setStatus('Checking the existing Clerk identity and granting access…');
    try {
      await api('/api/platform/owners', { method: 'POST', body: { clerkUserId } });
      state.pendingGrantId = null;
      state.candidates = [];
      search.value = '';
      candidateResults.hidden = true;
      setStatus('Platform-owner access was granted.');
      await loadOwners();
    } catch (error) {
      setStatus(error.message || 'Platform-owner access could not be granted.', 'error');
    } finally {
      state.busy = false;
      renderOwners();
      renderCandidates();
    }
  }

  async function removeOwner(ownerId) {
    state.busy = true;
    setStatus('Removing platform-owner access…');
    try {
      await api(`/api/platform/owners/${encodeURIComponent(ownerId)}`, { method: 'DELETE' });
      state.pendingRemovalId = null;
      setStatus('Platform-owner access was removed. Its audit references remain intact.');
      await loadOwners();
    } catch (error) {
      setStatus(error.message || 'Platform-owner access could not be removed.', 'error');
    } finally {
      state.busy = false;
      renderOwners();
    }
  }

  const searchForm = h('form', {
    class: 'owner-form owner-account-search',
    onsubmit: async (event) => {
      event.preventDefault();
      const query = search.value.trim();
      if (query.length < 2) {
        setStatus('Enter at least two characters to search.', 'error');
        search.focus();
        return;
      }
      state.busy = true;
      searchButton.disabled = true;
      candidateResults.hidden = true;
      setStatus('Searching existing Clerk accounts…');
      try {
        const result = await api(`/api/platform/owners/candidates?q=${encodeURIComponent(query)}`);
        if (!Array.isArray(result?.identities)) throw new Error('Clerk returned an incomplete search result.');
        state.candidates = result.identities;
        state.moreMatchesPossible = result.moreMatchesPossible === true;
        state.pendingGrantId = null;
        renderCandidates();
        setStatus(state.candidates.length
          ? `${state.candidates.length} matching ${state.candidates.length === 1 ? 'identity' : 'identities'} found.`
          : 'No matching Clerk identities were found.');
      } catch (error) {
        state.candidates = [];
        renderCandidates();
        setStatus(error.message || 'Clerk identity search could not be completed.', 'error');
      } finally {
        state.busy = false;
        searchButton.disabled = false;
      }
    },
  },
    h('div', { class: 'field' },
      h('label', { for: 'owner-account-search' }, 'Find an existing Clerk account'),
      search,
      h('span', { class: 'hint', id: 'owner-account-search-hint' },
        'Searches names, email addresses, phone numbers, usernames, and Clerk account IDs.')),
    h('div', { class: 'owner-form-actions' }, searchButton));

  const section = h('section', {
    class: 'owner-task-view owner-accounts-view',
    id: 'owner-view-owner-accounts',
    'aria-labelledby': 'owner-accounts-title',
    'data-owner-view': 'owner-accounts',
    hidden: true,
  },
    h('section', { class: 'owner-card', 'aria-labelledby': 'owner-accounts-title' },
      h('div', { class: 'owner-section-heading' },
        h('div', {}, h('span', { class: 'owner-kicker' }, 'PLATFORM ACCESS'), h('h2', { id: 'owner-accounts-title' }, 'Platform owner accounts')),
        ownerCount),
      h('p', { class: 'owner-section-copy' },
        'The platform has one initial owner and up to two additional owners. All owners can work across agencies, including casework. Only the initial owner can manage this roster.'),
      status,
      ownerList),
    h('section', { class: 'owner-card owner-account-grant-card', 'aria-labelledby': 'owner-account-grant-title' },
      h('span', { class: 'owner-kicker' }, 'ADD AN OWNER'),
      h('h2', { id: 'owner-account-grant-title' }, 'Grant access to an existing identity'),
      h('p', { class: 'owner-section-copy' },
        'No new account is created. The selected person signs in through the app’s existing Clerk sign-in.'),
      searchForm,
      candidateResults));

  loadOwners();
  return section;
}
