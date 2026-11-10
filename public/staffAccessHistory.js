import { api, h } from './shared.js';

function timezoneFromIso(timestamp) {
  const zone = timestamp.match(/(Z|[+-]\d{2}:\d{2})$/i)?.[1];
  if (!zone) return 'Timezone not specified';
  return zone.toUpperCase() === 'Z' ? 'UTC' : `UTC${zone.replace('-', '−')}`;
}

function historyRow(entry) {
  const time = h('time', { datetime: entry.timestamp }, entry.timestamp);
  return h('article', { class: 'staff-history-entry' },
    h('div', { class: 'staff-history-field' },
      h('span', { class: 'staff-history-label' }, 'Actor'),
      h('span', { class: 'staff-history-value' }, entry.actor),
    ),
    h('div', { class: 'staff-history-field' },
      h('span', { class: 'staff-history-label' }, 'Staff account'),
      h('span', { class: 'staff-history-value' }, entry.targetAccount),
    ),
    h('div', { class: 'staff-history-field' },
      h('span', { class: 'staff-history-label' }, 'Change'),
      h('span', { class: 'staff-history-value staff-history-action' }, entry.action),
    ),
    h('div', { class: 'staff-history-field staff-history-time' },
      h('span', { class: 'staff-history-label' }, 'Time'),
      time,
      h('span', { class: 'staff-history-zone' }, timezoneFromIso(entry.timestamp)),
    ),
  );
}

function validEntry(entry) {
  return entry && typeof entry === 'object'
    && typeof entry.actor === 'string'
    && typeof entry.targetAccount === 'string'
    && typeof entry.action === 'string'
    && typeof entry.timestamp === 'string';
}

export function createStaffAccessHistory(root) {
  const refreshButton = document.getElementById('refresh-staff-history');
  const state = { entries: [], nextBefore: null, loading: false, loaded: false, error: '', errorBefore: null, requestId: 0 };

  function setBusy() {
    root.setAttribute('aria-busy', state.loading ? 'true' : 'false');
    refreshButton.disabled = state.loading;
  }

  function render() {
    setBusy();
    const content = [];
    if (state.loading && state.entries.length === 0) {
      content.push(h('div', { class: 'staff-history-loading', role: 'status' },
        h('div', { class: 'staff-skeleton' }),
        h('div', { class: 'staff-skeleton' }),
        h('span', { class: 'visually-hidden' }, 'Loading staff access history'),
      ));
    } else if (!state.entries.length && state.loaded && !state.error) {
      content.push(h('div', { class: 'staff-history-empty' },
        h('strong', {}, 'No access changes recorded yet'),
        h('span', {}, 'When staff access changes, the event will appear here.'),
      ));
    }

    if (state.entries.length) {
      content.push(h('div', { class: 'staff-history-list', role: 'list', 'aria-label': 'Staff access history entries' },
        ...state.entries.map((entry) => {
          const row = historyRow(entry);
          row.setAttribute('role', 'listitem');
          return row;
        }),
      ));
    }

    if (state.error) {
      content.push(h('div', { class: 'staff-history-error', role: 'alert' },
        h('strong', {}, 'History could not be loaded'),
        h('p', {}, state.error),
        h('button', {
          type: 'button',
          class: 'button button-secondary',
          disabled: state.loading,
          onclick: () => requestPage(state.errorBefore),
        }, 'Retry history'),
      ));
    }

    if (state.loading && state.loaded) {
      content.push(h('p', { class: 'staff-history-status', role: 'status' }, 'Refreshing staff access history…'));
    }

    const controls = [];
    if (state.entries.length) {
      controls.push(h('p', { class: 'staff-history-count' }, `${state.entries.length} ${state.entries.length === 1 ? 'entry' : 'entries'} shown`));
    }
    if (state.nextBefore !== null && !state.error) {
      controls.push(h('button', {
        type: 'button',
        class: 'button button-secondary',
        disabled: state.loading,
        onclick: loadOlder,
      }, state.loading ? 'Loading older entries…' : 'Load older entries'));
    }
    if (controls.length) content.push(h('div', { class: 'staff-history-controls' }, ...controls));
    root.replaceChildren(...content);
  }

  async function requestPage(before) {
    const requestId = ++state.requestId;
    const restoreFocus = root.contains(document.activeElement);
    const previousCount = state.entries.length;
    state.loading = true;
    state.error = '';
    render();
    const path = before === null
      ? '/api/admin/staff/history'
      : `/api/admin/staff/history?before=${encodeURIComponent(String(before))}`;
    try {
      const result = await api(path);
      if (requestId !== state.requestId) return;
      if (!Array.isArray(result?.history) || !result.history.every(validEntry)
        || !(result.nextBefore === null || (Number.isSafeInteger(result.nextBefore) && result.nextBefore > 0))) {
        throw new Error('Invalid history response');
      }
      const entries = result.history;
      if (before === null) state.entries = entries;
      else state.entries.push(...entries);
      state.nextBefore = typeof result?.nextBefore === 'number' && Number.isFinite(result.nextBefore)
        ? result.nextBefore
        : null;
      state.errorBefore = null;
      state.loaded = true;
    } catch (error) {
      if (requestId !== state.requestId) return;
      if (error.status === 401 || error.status === 403) {
        state.entries = [];
        state.nextBefore = null;
      }
      state.error = 'Try again in a moment. Staff access changes are not affected by history availability.';
      state.errorBefore = before;
      state.loaded = true;
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        render();
        if (restoreFocus) {
          const focusTarget = state.error
            ? root.querySelector('.staff-history-error button')
            : before !== null ? root.querySelectorAll('.staff-history-entry')[previousCount] : refreshButton;
          if (focusTarget) {
            if (focusTarget.tagName === 'ARTICLE') focusTarget.tabIndex = -1;
            focusTarget.focus();
          } else refreshButton.focus();
        }
      }
    }
  }

  function refresh() {
    state.entries = [];
    state.nextBefore = null;
    state.loaded = false;
    return requestPage(null);
  }

  function loadOlder() {
    if (state.loading || state.nextBefore === null) return;
    return requestPage(state.nextBefore);
  }

  refreshButton.addEventListener('click', refresh);

  return {
    refresh: () => requestPage(null),
    load: refresh,
  };
}
