import { api, applyAgencyBranding, h, requireStaff, wireSignOut } from './shared.js';
import { createStaffAccessHistory } from './staffAccessHistory.js';

const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const listRoot = document.getElementById('staff-list');
const listSummary = document.getElementById('staff-list-summary');
const pageNotice = document.getElementById('page-notice');
const codePanel = document.getElementById('staff-code');
const createForm = document.getElementById('create-form');
const createButton = document.getElementById('create-submit');
const refreshButton = document.getElementById('refresh-staff');
const createStatus = document.getElementById('create-status');
const usernameInput = document.getElementById('username');
const usernameError = document.getElementById('username-error');
let accessHistory = null;

const state = { staff: [], busy: false, pendingDisable: null, loading: true };

function clearDisplayedCode() {
  codePanel.hidden = true;
  codePanel.replaceChildren();
}

document.addEventListener('click', (event) => {
  // Let the operator select/copy the code. Other actions dismiss it.
  if (!codePanel.contains(event.target)) clearDisplayedCode();
}, true);
document.addEventListener('input', clearDisplayedCode, true);
document.addEventListener('change', clearDisplayedCode, true);
document.addEventListener('submit', clearDisplayedCode, true);
window.addEventListener('pagehide', clearDisplayedCode);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) clearDisplayedCode();
});

function clearNotice() {
  pageNotice.replaceChildren();
}

function showNotice(kind, title, message, retry) {
  const content = [h('strong', {}, title), h('p', {}, message)];
  if (retry) content.push(h('button', { type: 'button', class: 'button button-secondary staff-retry', onclick: retry }, 'Try again'));
  pageNotice.replaceChildren(h('div', { class: `message message-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, ...content));
  pageNotice.focus();
}

function exactExpiry(expiresAt) {
  return h('time', { datetime: expiresAt }, expiresAt);
}

function showCode(code, expiresAt, heading = 'One-time access code') {
  if (typeof code !== 'string' || !code || typeof expiresAt !== 'string' || !expiresAt) return;
  codePanel.hidden = false;
  codePanel.replaceChildren(
    h('h3', { id: 'staff-code-heading', tabindex: '-1' }, heading),
    h('p', {}, 'This code is shown once and grants agency access to whoever redeems it while signed into Clerk at /staff-access. Verify the intended account holder before sharing it through an approved private channel. It works once; replacing it invalidates the previous code.'),
    h('p', { class: 'staff-code-value' }, code),
    h('p', { class: 'staff-code-expiry' }, 'Expires at ', exactExpiry(expiresAt)),
    h('button', {
      type: 'button',
      class: 'button button-secondary',
      id: 'dismiss-staff-code',
      onclick: () => {
        clearDisplayedCode();
        createButton.focus();
      },
    }, 'Dismiss code'),
  );
  document.getElementById('staff-code-heading').focus();
}

function roleLabel(staff) {
  return staff.isOwner ? 'Owner · Administrator' : staff.role === 'admin' ? 'Administrator' : 'Caseworker';
}

function statusPill(text, className = '') {
  return h('span', { class: `staff-pill ${className}`.trim() }, text);
}

function makeDisableConfirmation(staff) {
  const confirm = h('button', {
    type: 'button',
    class: 'button',
    disabled: state.busy,
    onclick: () => updateStatus(staff.username, true),
  }, 'Confirm disable');
  const cancel = h('button', {
    type: 'button',
    class: 'button button-secondary',
    disabled: state.busy,
    onclick: () => {
      state.pendingDisable = null;
      renderList();
    },
  }, 'Keep enabled');
  return h(
    'div',
    { class: 'staff-confirm', role: 'group', 'aria-label': `Confirm disabling ${staff.displayName}` },
    h('p', {}, `Disable agency access for ${staff.displayName}? Access ends immediately and pending link codes are invalidated. Their Clerk identity and access in other agencies are unchanged.`),
    h('div', { class: 'button-row' }, confirm, cancel),
  );
}

function renderStaffRow(staff) {
  const role = roleLabel(staff);
  const meta = [
    statusPill(role, staff.isOwner ? 'staff-pill-owner' : ''),
    statusPill(staff.disabled ? 'Disabled' : 'Enabled', staff.disabled ? 'staff-pill-disabled' : 'staff-pill-linked'),
    statusPill(staff.linked ? 'Linked' : 'Unlinked', staff.linked ? 'staff-pill-linked' : 'staff-pill-unlinked'),
  ];
  if (!staff.linked && staff.linkExpiresAt) {
    meta.push(statusPill(`Pending link expires ${staff.linkExpiresAt}`, 'staff-pill-unlinked'));
  }

  const actions = h('div', { class: 'staff-row-actions' });
  if (!staff.disabled && !staff.linked) {
    const verificationId = `verify-link-${staff.username}`;
    const verification = h('input', {
      type: 'checkbox',
      id: verificationId,
      required: true,
      disabled: state.busy,
      'aria-describedby': `${verificationId}-hint`,
    });
    const issue = h('button', {
      type: 'button',
      class: 'button button-secondary',
      disabled: state.busy,
      onclick: () => {
        if (!verification.checked) {
          verification.setCustomValidity('Verify this staff member’s identity before issuing an access code.');
          verification.reportValidity();
          verification.setCustomValidity('');
          return;
        }
        issueStaffLink(staff.username);
      },
    }, staff.linkExpiresAt ? 'Replace pending link' : 'Issue access link');
    verification.addEventListener('change', () => {
      verification.setCustomValidity('');
    });
    actions.append(
      h('label', { class: 'check', for: verificationId }, verification, h('span', { id: `${verificationId}-hint` }, 'I verified this staff member’s identity.')),
      issue,
    );
  }

  if (!staff.isOwner) {
    if (state.pendingDisable === staff.username) {
      actions.append(makeDisableConfirmation(staff));
    } else {
      actions.append(h('button', {
        type: 'button',
        class: `button ${staff.disabled ? 'button-secondary' : 'button-link'}`,
        disabled: state.busy,
        onclick: () => {
          if (staff.disabled) updateStatus(staff.username, false);
          else {
            state.pendingDisable = staff.username;
            renderList();
            document.querySelector('.staff-confirm button')?.focus();
          }
        },
      }, staff.disabled ? 'Enable staff' : 'Disable staff'));
    }
  }

  const displayName = staff.displayName || staff.username;
  return h(
    'article',
    { class: 'staff-row' },
    h(
      'div',
      { class: 'staff-row-main' },
      h('div', { class: 'staff-name-line' },
        h('span', { class: 'staff-name' }, displayName),
        h('span', { class: 'staff-username' }, `@${staff.username}`),
      ),
      h('div', { class: 'staff-meta', 'aria-label': 'Staff status' }, ...meta),
    ),
    actions,
  );
}

function renderList() {
  listRoot.setAttribute('aria-busy', state.loading || state.busy ? 'true' : 'false');
  refreshButton.disabled = state.busy;
  if (state.loading) {
    listSummary.textContent = 'Loading staff records…';
    listRoot.replaceChildren(h('div', { class: 'staff-loading', role: 'status' },
      h('div', { class: 'staff-skeleton' }),
      h('div', { class: 'staff-skeleton' }),
      h('span', { class: 'visually-hidden' }, 'Loading staff records'),
    ));
    return;
  }
  listSummary.textContent = `${state.staff.length} ${state.staff.length === 1 ? 'staff member' : 'staff members'} in this agency`;
  if (!state.staff.length) {
    listRoot.replaceChildren(h('div', { class: 'staff-empty' },
      h('strong', {}, 'No staff accounts yet'),
      h('span', {}, 'Create an agency staff account to begin.'),
    ));
    return;
  }
  listRoot.replaceChildren(...state.staff.map(renderStaffRow));
}

function setBusy(busy) {
  state.busy = busy;
  createButton.disabled = busy;
  refreshButton.disabled = busy;
  renderList();
}

async function loadStaff() {
  state.loading = true;
  renderList();
  try {
    const result = await api('/api/admin/staff');
    state.staff = Array.isArray(result?.staff) ? result.staff : [];
    state.loading = false;
    state.pendingDisable = null;
    renderList();
    clearNotice();
  } catch (error) {
    state.loading = false;
    listSummary.textContent = 'Staff records could not be loaded';
    listRoot.replaceChildren(h('div', { class: 'staff-empty' },
      h('strong', {}, 'Staff list unavailable'),
      h('span', {}, error.message || 'Try again in a moment.'),
      h('button', { type: 'button', class: 'button button-secondary staff-retry', onclick: loadStaff }, 'Retry loading staff'),
    ));
    listRoot.setAttribute('aria-busy', 'false');
    showNotice('error', 'Could not load agency staff', error.message || 'Try again in a moment.');
  }
}

async function refreshHistorySafely() {
  try {
    await accessHistory?.refresh();
  } catch {
    // History is a separate, read-only view; it must not change the result of a staff operation.
  }
}

async function issueStaffLink(username) {
  clearDisplayedCode();
  clearNotice();
  setBusy(true);
  try {
    const result = await api(`/api/admin/staff/${encodeURIComponent(username)}/link`, {
      method: 'POST',
      body: { identityVerified: true },
    });
    await loadStaff();
    void refreshHistorySafely();
    showCode(result.code, result.expiresAt, 'Staff access link');
  } catch (error) {
    showNotice('error', 'Could not issue an access link', error.message || 'Try again.');
  } finally {
    setBusy(false);
    if (!codePanel.hidden) document.getElementById('staff-code-heading')?.focus();
  }
}

async function updateStatus(username, disabled) {
  clearDisplayedCode();
  clearNotice();
  state.pendingDisable = null;
  setBusy(true);
  try {
    const result = await api(`/api/admin/staff/${encodeURIComponent(username)}/status`, {
      method: 'POST',
      body: { disabled },
    });
    await loadStaff();
    void refreshHistorySafely();
    showNotice('success', disabled ? 'Staff access disabled' : 'Staff access enabled', `${result.username} is now ${result.disabled ? 'disabled' : 'enabled'}.`);
  } catch (error) {
    showNotice('error', 'Could not update staff status', error.message || 'Try again.');
  } finally {
    setBusy(false);
    pageNotice.focus();
  }
}

usernameInput.addEventListener('input', () => {
  const valid = !usernameInput.value || usernamePattern.test(usernameInput.value);
  usernameInput.setAttribute('aria-invalid', valid ? 'false' : 'true');
  usernameError.textContent = valid || !usernameInput.value ? '' : 'Use 3–32 lowercase letters, numbers, dots, underscores, or hyphens. Start with a letter or number.';
});

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearDisplayedCode();
  clearNotice();
  createStatus.textContent = '';

  if (!usernamePattern.test(usernameInput.value)) {
    usernameInput.setAttribute('aria-invalid', 'true');
    usernameError.textContent = 'Use 3–32 lowercase letters, numbers, dots, underscores, or hyphens. Start with a letter or number.';
    usernameInput.focus();
    return;
  }
  usernameInput.setAttribute('aria-invalid', 'false');
  usernameError.textContent = '';

  const displayName = document.getElementById('displayName').value.trim();
  if (!displayName) {
    document.getElementById('displayName').setCustomValidity('Enter a display name.');
    document.getElementById('displayName').reportValidity();
    document.getElementById('displayName').setCustomValidity('');
    return;
  }
  if (!createForm.reportValidity()) return;

  const role = document.getElementById('role').value;
  const verification = document.getElementById('identityVerified');
  if (!verification.checked) {
    verification.reportValidity();
    return;
  }

  setBusy(true);
  try {
    const result = await api('/api/admin/staff', {
      method: 'POST',
      body: {
        username: usernameInput.value,
        displayName,
        role,
        identityVerified: true,
      },
    });
    createForm.reset();
    usernameInput.setAttribute('aria-invalid', 'false');
    usernameError.textContent = '';
    await loadStaff();
    void refreshHistorySafely();
    createStatus.textContent = `${result.user?.displayName || displayName} added as ${role === 'admin' ? 'admin' : 'caseworker'}.`;
    if (result.link?.code && result.link?.expiresAt) showCode(result.link.code, result.link.expiresAt, 'One-time staff access code');
  } catch (error) {
    showNotice('error', 'Could not create staff access', error.message || 'Try again.');
  } finally {
    setBusy(false);
    if (!codePanel.hidden) document.getElementById('staff-code-heading')?.focus();
  }
});

refreshButton.addEventListener('click', () => {
  clearDisplayedCode();
  clearNotice();
  loadStaff();
});

document.getElementById('sign-out').addEventListener('click', clearDisplayedCode, true);

async function start() {
  let session;
  try {
    session = await requireStaff();
  } catch (error) {
    document.getElementById('staff-loading').hidden = true;
    document.getElementById('staff-page').hidden = false;
    createForm.hidden = true;
    showNotice('error', 'Staff session unavailable', error.message || 'Refresh the page and try again.');
    state.loading = false;
    renderList();
    return;
  }

  applyAgencyBranding(session);
  document.getElementById('staff-loading').hidden = true;
  document.getElementById('staff-page').hidden = false;
  wireSignOut(document.getElementById('sign-out'));
  document.getElementById('agency-title').textContent = `${session.agencyName} Staff`;
  document.getElementById('staff-actor').textContent = `${session.user.displayName}${session.user.isOwner ? ' · Agency owner' : ''}`;
  document.title = `${session.agencyName} staff management`;

  const isOwner = session.user.isOwner === true;
  const isAdmin = session.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    state.loading = false;
    document.getElementById('staff-page').replaceChildren(
      h('section', { class: 'staff-role-block', role: 'alert' },
        h('span', { class: 'staff-kicker' }, 'Restricted access'),
        h('h1', {}, 'Staff management is for agency admins'),
        h('p', {}, 'Your agency role is caseworker. Caseworkers can review benefits-verification work, but cannot create staff grants or change staff access. If you need this access, contact your agency admin or owner.'),
        h('p', {}, h('a', { href: '/caseworker.html' }, 'Return to the case manager workspace')),
      ),
    );
    return;
  }
  accessHistory = createStaffAccessHistory(document.getElementById('staff-history'));
  await loadStaff();
  await accessHistory.load();
}

start();
