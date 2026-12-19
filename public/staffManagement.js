import { api, applyAgencyBranding, h, requireStaff, wireSignOut } from './shared.js';
import { createStaffAccessHistory } from './staffAccessHistory.js';
import { bindStaffCreationForm } from './staffManagementCreateForm.js';
import { createStaffManagementDirectory } from './staffManagementDirectory.js';
import { mountStaffInvitationSender } from './staffInvitationSender.js';
import { mountPasswordPolicySetting } from './passwordPolicySetting.js';

const listRoot = document.getElementById('staff-list');
const listSummary = document.getElementById('staff-list-summary');
const pageNotice = document.getElementById('page-notice');
const createForm = document.getElementById('create-form');
const createButton = document.getElementById('create-submit');
const refreshButton = document.getElementById('refresh-staff');
let accessHistory = null;

const state = { staff: [], busy: false, pendingDisable: null, loading: true, editing: null, inviting: null, actor: null,
  invitationSendingEnabled: false };
const createFormView = bindStaffCreationForm({
  form: createForm,
  status: document.getElementById('create-status'),
  onAttempt: clearNotice,
  onCreate: createStaffAccount,
});
const directory = createStaffManagementDirectory({
  root: listRoot,
  summary: listSummary,
  refreshButton,
  state,
  updateStatus,
  saveDetails,
  issueInvite: issueStaffInvite,
  changeProgram,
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

function roleLabel(staff) {
  return staff.isOwner ? 'Owner · Administrator' : staff.role === 'admin' ? 'Administrator' : 'Caseworker';
}

function renderList() {
  directory.render();
}

function setBusy(busy) {
  state.busy = busy;
  createButton.disabled = busy || !state.invitationSendingEnabled;
  refreshButton.disabled = busy;
  renderList();
}

async function loadStaff() {
  state.loading = true;
  renderList();
  try {
    const result = await api('/api/admin/staff');
    state.staff = Array.isArray(result?.staff) ? result.staff : [];
    state.assignablePrograms = result.assignablePrograms || [];
    state.loading = false;
    state.pendingDisable = null;
    renderList();
    clearNotice();
  } catch (error) {
    state.loading = false;
    directory.showUnavailable(error.message, loadStaff);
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

async function issueStaffInvite(username, email) {
  if (!state.invitationSendingEnabled) return;
  clearNotice();
  setBusy(true);
  try {
    const result = await api(`/api/admin/staff/${encodeURIComponent(username)}/invite`, {
      method: 'POST',
      body: { email, identityVerified: true },
    });
    state.inviting = null;
    await loadStaff();
    void refreshHistorySafely();
    showNotice('success', 'Invitation sent', `A one-time access code was sent to the verified work email. It expires at ${result.expiresAt}.`);
  } catch (error) {
    state.inviting = null;
    await loadStaff();
    if (error.code === 'staff_invite_failed') {
      showNotice('error', 'Invitation could not be sent', 'The staff account is still unlinked. Check the sender settings, then use Resend invitation.');
    } else {
      showNotice('error', 'Could not send staff invitation', error.message || 'Try again.');
    }
  } finally {
    setBusy(false);
    pageNotice.focus();
  }
}

async function updateStatus(username, disabled) {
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

async function changeProgram(username, programCode, granted) {
  if (!programCode || state.busy) return;
  setBusy(true);
  try {
    await api(`/api/admin/staff/${encodeURIComponent(username)}/program-access`, {
      method: 'PATCH', body: { programCode, granted },
    });
    await loadStaff();
    void refreshHistorySafely();
    showNotice('success', granted ? 'Program assigned' : 'Program assignment removed', `${programCode} · @${username}`);
  } catch (error) {
    showNotice('error', 'Could not change program access', error.message || 'Try again.');
  } finally {
    setBusy(false);
  }
}

async function saveDetails(staff, details) {
  clearNotice();
  setBusy(true);
  try {
    const result = await api(`/api/admin/staff/${encodeURIComponent(staff.username)}/details`, {
      method: 'POST', body: details,
    });
    state.editing = null;
    if (result.user.id === state.actor.id) {
      state.actor = result.user;
      document.getElementById('staff-actor').textContent = `${result.user.displayName}${result.user.isOwner ? ' · Agency owner' : ''}`;
      if (result.user.role !== 'admin') {
        // Do not issue a privileged refresh after a successful self-demotion.
        showRestrictedAccess('Your role is now caseworker. Your changes were saved, and staff-management access has ended. Another agency administrator must restore it.');
        return;
      }
    }
    await loadStaff();
    void refreshHistorySafely();
    showNotice('success', 'Staff details saved', `${result.user.username} is now ${result.user.displayName}, ${roleLabel(result.user)}. Account identity and case history are unchanged.`);
  } catch (error) {
    showNotice('error', 'Could not save staff details', error.message || 'Try again.');
  } finally {
    setBusy(false);
    pageNotice.focus();
  }
}

function showRestrictedAccess(message) {
  state.staff = [];
  state.editing = null;
  state.loading = false;
  document.getElementById('staff-page').replaceChildren(
    h('section', { class: 'staff-role-block', role: 'alert', tabindex: '-1', id: 'staff-restricted' },
      h('span', { class: 'staff-kicker' }, 'Restricted access'),
      h('h1', {}, 'Staff management is for agency admins'),
      h('p', {}, message),
      h('p', {}, h('a', { href: '/caseworker.html' }, 'Return to cases')),
    ),
  );
  document.getElementById('staff-restricted').focus();
}

async function createStaffAccount(details) {
  if (!state.invitationSendingEnabled) return;
  setBusy(true);
  try {
    const result = await api('/api/admin/staff', {
      method: 'POST',
      body: { ...details, identityVerified: true },
    });
    createFormView.reset();
    await loadStaff();
    void refreshHistorySafely();
    createFormView.setStatus(`${result.user?.displayName || details.displayName} added as ${details.role === 'admin' ? 'admin' : 'caseworker'}. The one-time invitation was emailed.`);
  } catch (error) {
    if (error.code === 'staff_invite_failed') {
      createFormView.reset();
      await loadStaff();
      showNotice('error', 'Staff account created, invitation not sent', 'The account is unlinked. Check the sender settings, then use Resend invitation in the staff list.');
    } else {
      showNotice('error', 'Could not create staff access', error.message || 'Try again.');
    }
  } finally {
    setBusy(false);
  }
}

refreshButton.addEventListener('click', () => {
  clearNotice();
  loadStaff();
});

async function start() {
  let session;
  try {
    session = await requireStaff();
  } catch (error) {
    document.getElementById('staff-loading').hidden = true;
    document.getElementById('staff-page').hidden = false;
    createFormView.setHidden(true);
    showNotice('error', 'Staff session unavailable', error.message || 'Refresh the page and try again.');
    state.loading = false;
    renderList();
    return;
  }

  applyAgencyBranding(session, { pageLabel: 'Staff management' });
  state.actor = session.user;
  document.getElementById('staff-loading').hidden = true;
  document.getElementById('staff-page').hidden = false;
  wireSignOut(document.getElementById('sign-out'));
  document.getElementById('staff-actor').textContent = `${session.user.displayName}${session.user.isOwner ? ' · Agency owner' : ''}`;

  const isOwner = session.user.isOwner === true;
  const isAdmin = session.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    showRestrictedAccess('Your agency role is caseworker. Caseworkers can review benefits-verification work, but cannot create staff grants or change staff access. If you need this access, contact your agency admin or owner.');
    return;
  }
  if (isOwner && session.staffAuthProvider === 'local') void mountPasswordPolicySetting(document.getElementById('staff-password-policy'));
  accessHistory = createStaffAccessHistory(document.getElementById('staff-history'));
  void mountStaffInvitationSender(document.getElementById('staff-invitation-sender'), (ready) => {
    state.invitationSendingEnabled = ready;
    if (!ready) state.inviting = null;
    setBusy(state.busy);
  });
  await loadStaff();
  await accessHistory.load();
}

start();
