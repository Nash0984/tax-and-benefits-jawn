import { h } from './shared.js';

function roleLabel(staff) {
  return staff.isOwner ? 'Owner · Administrator' : staff.role === 'admin' ? 'Administrator' : 'Caseworker';
}

function statusPill(text, className = '') {
  return h('span', { class: `staff-pill ${className}`.trim() }, text);
}

export function createStaffManagementDirectory({ root, summary, refreshButton, state, updateStatus, saveDetails, issueInvite, changeProgram }) {
  function programAssignments(staff) {
    const assigned = staff.programCodes || [];
    const options = (state.assignablePrograms || []).filter((code) => !assigned.includes(code));
    const select = h('select', { 'aria-label': `Program to assign to ${staff.username}`, required: true, disabled: state.busy },
      h('option', { value: '' }, 'Choose a program'),
      ...options.map((code) => h('option', { value: code }, code)));
    return h('details', { class: 'staff-program-assignments' },
      h('summary', {}, `Program assignments (${assigned.length})`),
      assigned.length ? h('ul', {}, ...assigned.map((code) => h('li', {},
        `${code} `,
        h('button', { type: 'button', class: 'button button-secondary', disabled: state.busy,
          'aria-label': `Remove ${code} from ${staff.username}`, onclick: () => changeProgram(staff.username, code, false) }, 'Remove'))))
        : h('p', {}, 'No program case access.'),
      options.length ? h('form', { onsubmit: (event) => {
        event.preventDefault();
        void changeProgram(staff.username, select.value, true);
      } }, select, h('button', { type: 'submit', class: 'button button-secondary', disabled: state.busy }, 'Assign program')) : null);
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
        render();
      },
    }, 'Keep enabled');
    return h(
      'div',
      { class: 'staff-confirm', role: 'group', 'aria-label': `Confirm disabling ${staff.displayName}` },
      h('p', {}, `Disable agency access for ${staff.displayName}? Access ends immediately and pending link codes are invalidated. Their Clerk identity and access in other agencies are unchanged.`),
      h('div', { class: 'button-row' }, confirm, cancel),
    );
  }

  function beginEdit(staff) {
    state.pendingDisable = null;
    state.editing = { username: staff.username, displayName: staff.displayName, role: staff.role, confirmed: false };
    render();
    document.getElementById(`edit-name-${staff.username}`)?.focus();
  }

  function closeEdit(username) {
    state.editing = null;
    render();
    document.getElementById(`edit-staff-${username}`)?.focus();
  }

  function makeEditForm(staff) {
    const draft = state.editing;
    const nameId = `edit-name-${staff.username}`;
    const roleId = `edit-role-${staff.username}`;
    const hintId = `edit-hint-${staff.username}`;
    const name = h('input', {
      id: nameId, class: 'input input-wide', required: true, maxlength: '100', value: draft.displayName,
      disabled: state.busy,
      oninput: (event) => { draft.displayName = event.target.value; },
    });
    const role = h('select', {
      id: roleId, class: 'input input-wide', disabled: state.busy || staff.isOwner,
      'aria-describedby': hintId,
      onchange: (event) => {
        draft.role = event.target.value;
        draft.confirmed = false;
        render();
        document.getElementById(roleId)?.focus();
      },
    },
    h('option', { value: 'caseworker' }, 'Caseworker'),
    h('option', { value: 'admin' }, 'Administrator'));
    role.value = draft.role;
    const changedRole = draft.role !== staff.role;
    const selfDemotion = staff.id === state.actor.id && changedRole && draft.role === 'caseworker';
    const form = h('form', {
      class: 'staff-confirm', 'aria-label': `Edit ${staff.username}`,
      onsubmit: (event) => {
        event.preventDefault();
        if (state.busy) return;
        if (!name.value.trim()) {
          name.setCustomValidity('Enter a display name.');
          name.reportValidity();
          name.setCustomValidity('');
          return;
        }
        if (!form.reportValidity()) return;
        saveDetails(staff, { displayName: draft.displayName.trim(), role: draft.role });
      },
    },
    h('div', { class: 'field' }, h('label', { for: nameId }, 'Display name'), name),
    h('div', { class: 'field' }, h('label', { for: roleId }, 'Agency role'), role),
    h('p', { id: hintId }, staff.isOwner
      ? 'The owner must remain an administrator. Ownership cannot be transferred here.'
      : 'Administrators can manage agency staff. Role changes apply on the next request.'),
    h('p', {}, 'The username, account identity, case history, and enabled or disabled status will not change.'));
    if (changedRole) {
      form.append(h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', required: true, checked: draft.confirmed, disabled: state.busy,
          onchange: (event) => { draft.confirmed = event.target.checked; },
        }),
        h('span', {}, selfDemotion
          ? 'I understand I will lose staff-management access immediately after saving. Another administrator must restore it.'
          : `I confirm changing ${staff.username} from ${roleLabel(staff)} to ${draft.role === 'admin' ? 'Administrator' : 'Caseworker'}.`),
      ));
    }
    form.append(h('div', { class: 'button-row' },
      h('button', { type: 'submit', class: 'button', disabled: state.busy }, 'Save changes'),
      h('button', { type: 'button', class: 'button button-secondary', disabled: state.busy, onclick: () => closeEdit(staff.username) }, 'Cancel'),
    ));
    return form;
  }

  function makeInvitationForm(staff) {
    const emailId = `invite-email-${staff.username}`;
    const confirmId = `invite-confirm-${staff.username}`;
    const email = h('input', {
      id: emailId, class: 'input', type: 'email', required: true, maxlength: '254',
      autocomplete: 'email', value: state.inviting?.email ?? '', disabled: state.busy,
    });
    const verification = h('input', {
      id: confirmId, type: 'checkbox', required: true, disabled: state.busy,
    });
    const form = h('form', {
      class: 'staff-confirm',
      'aria-label': `Email a staff invitation to ${staff.displayName}`,
      onsubmit: (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        state.inviting = { username: staff.username, email: email.value };
        issueInvite(staff.username, email.value);
      },
    },
    h('div', { class: 'field' },
      h('label', { for: emailId }, 'Verified work email'),
      email),
    h('label', { class: 'check', for: confirmId }, verification,
      h('span', {}, 'I confirmed this address belongs to the intended staff member.')),
    h('div', { class: 'button-row' },
      h('button', { type: 'submit', class: 'button', disabled: state.busy || !state.invitationSendingEnabled }, 'Send one-time invite'),
      h('button', {
        type: 'button', class: 'button button-secondary', disabled: state.busy,
        onclick: () => {
          state.inviting = null;
          render();
          document.getElementById(`invite-staff-${staff.username}`)?.focus();
        },
      }, 'Cancel')));
    return form;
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
    if (state.editing?.username === staff.username) {
      actions.append(makeEditForm(staff));
    } else {
      actions.append(h('button', {
        id: `edit-staff-${staff.username}`, type: 'button', class: 'button button-secondary',
        disabled: state.busy, onclick: () => beginEdit(staff),
      }, 'Edit details'));
    }
    if (state.editing?.username !== staff.username && !staff.disabled && !staff.linked) {
      if (state.inviting?.username === staff.username) {
        actions.append(makeInvitationForm(staff));
      } else {
        actions.append(h('button', {
          id: `invite-staff-${staff.username}`,
          type: 'button',
          class: 'button button-secondary',
          disabled: state.busy || !state.invitationSendingEnabled,
          'aria-describedby': 'invitation-sender-status',
          onclick: () => {
            state.inviting = { username: staff.username, email: '' };
            render();
            document.getElementById(`invite-email-${staff.username}`)?.focus();
          },
        }, staff.linkExpiresAt ? 'Resend invitation' : 'Send invitation'));
      }
    }

    if (!staff.isOwner && state.editing?.username !== staff.username) {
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
              state.editing = null;
              state.pendingDisable = staff.username;
              render();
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
        programAssignments(staff),
      ),
      actions,
    );
  }

  function render() {
    root.setAttribute('aria-busy', state.loading || state.busy ? 'true' : 'false');
    refreshButton.disabled = state.busy;
    if (state.loading) {
      summary.textContent = 'Loading staff records…';
      root.replaceChildren(h('div', { class: 'staff-loading', role: 'status' },
        h('div', { class: 'staff-skeleton' }),
        h('div', { class: 'staff-skeleton' }),
        h('span', { class: 'visually-hidden' }, 'Loading staff records'),
      ));
      return;
    }
    summary.textContent = `${state.staff.length} ${state.staff.length === 1 ? 'staff member' : 'staff members'} in this agency`;
    if (!state.staff.length) {
      root.replaceChildren(h('div', { class: 'staff-empty' },
        h('strong', {}, 'No staff accounts yet'),
        h('span', {}, 'Create an agency staff account to begin.'),
      ));
      return;
    }
    root.replaceChildren(...state.staff.map(renderStaffRow));
  }

  function showUnavailable(message, retry) {
    summary.textContent = 'Staff records could not be loaded';
    root.replaceChildren(h('div', { class: 'staff-empty' },
      h('strong', {}, 'Staff list unavailable'),
      h('span', {}, message || 'Try again in a moment.'),
      h('button', { type: 'button', class: 'button button-secondary staff-retry', onclick: retry }, 'Retry loading staff'),
    ));
    root.setAttribute('aria-busy', 'false');
  }

  return { render, showUnavailable };
}
