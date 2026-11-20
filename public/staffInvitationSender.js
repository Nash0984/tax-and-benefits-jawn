import { api, h } from './shared.js';

const PATH = '/api/admin/staff-invitation-sender';
const STATUS = {
  missing: 'Invitations are paused until this agency saves and approves a sender.',
  branding_conflict: 'Invitations are paused. Update the sender to use agency-only branding.',
  provider_not_configured: 'Invitations are paused. Ask email operations to configure this agency’s sending domain and domain verifier.',
  awaiting_approval: 'Invitations are paused until an authorized approver reviews the saved sender and confirms the reply mailbox.',
  ready: 'The agency’s invitation sender is approved and configured. Its sending domain is checked before each invitation.',
};

export async function mountStaffInvitationSender(root, onReadiness) {
  const status = h('p', { id: 'invitation-sender-status', role: 'status', tabindex: '-1' }, 'Loading sender settings…');
  const error = h('p', { role: 'alert', hidden: true });
  const content = h('div', {});
  root.append(status, error, content);
  root.hidden = false;
  await load();

  async function load(focusStatus = false) {
    try {
      render(await api(PATH));
      if (focusStatus) status.focus();
    } catch {
      onReadiness(false);
      status.textContent = 'Sender settings could not be loaded.';
      content.replaceChildren(h('button', { type: 'button', class: 'button button-secondary', onclick: () => load(true) }, 'Retry loading sender settings'));
    }
  }

  function render(settings) {
    onReadiness(settings.configuration === 'ready');
    error.hidden = true;
    status.textContent = STATUS[settings.configuration] ?? 'The sender status is unavailable.';
    const form = h('form', { class: 'staff-form' });
    const fields = [
      ['displayName', 'Sender display name', 'text', 100],
      ['fromEmail', 'From email address', 'email', 254],
      ['replyTo', 'Reply-to email address', 'email', 254],
    ].map(([key, label, type, maxlength]) => {
      const id = `invite-sender-${key}`;
      const input = h('input', {
        id, name: key, type, maxlength, required: true, class: 'usa-input input input-wide',
        value: settings.identity?.[key] ?? '', readonly: !settings.canEdit,
      });
      form.append(h('div', { class: 'field' }, h('label', { for: id, class: 'usa-label' }, label), input));
      return input;
    });
    const actions = h('div', { class: 'staff-actions' });
    const save = h('button', { type: 'submit', class: 'usa-button button' }, 'Save sender settings');
    if (settings.canEdit) actions.append(save);
    const canApprove = settings.canApprove && settings.configuration === 'awaiting_approval';
    const approve = h('button', { type: 'button', class: 'button button-secondary', disabled: true }, 'Approve saved sender');
    const revoke = h('button', { type: 'button', class: 'button button-secondary' }, 'Revoke approval');
    if (canApprove) {
      const confirmed = h('input', { type: 'checkbox', id: 'invite-sender-confirm' });
      form.append(h('label', { class: 'check', for: confirmed.id }, confirmed,
        h('span', {}, 'I confirm this exact sender identity is authorized by the agency and the Reply-to mailbox is monitored.')));
      actions.append(approve);
      confirmed.addEventListener('change', () => {
        approve.disabled = !confirmed.checked || fields.some((field) => field.value !== settings.identity[field.name]);
      });
      for (const field of fields) field.addEventListener('input', () => {
        confirmed.checked = false;
        approve.disabled = true;
      });
    }
    if (settings.canApprove && settings.approved) actions.append(revoke);
    form.append(actions);
    if (settings.canEdit) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        void update(PATH, 'PUT', {
          version: settings.version,
          ...Object.fromEntries(fields.map(({ name, value }) => [name, value])),
        }, save);
      });
    }
    approve.addEventListener('click', () => update(`${PATH}/approval`, 'POST', { version: settings.version, approve: true, mailboxConfirmed: true }, approve));
    revoke.addEventListener('click', () => update(`${PATH}/approval`, 'POST', { version: settings.version, approve: false }, revoke));
    content.replaceChildren(form);
    if (settings.canEdit) content.append(h('p', { class: 'hint' }, 'Saving different details pauses new invitations until those details are approved.'));

    async function update(path, method, body, trigger) {
      content.querySelector('[data-reload-sender]')?.remove();
      const controls = [...form.elements];
      const disabledBefore = controls.map((control) => control.disabled);
      controls.forEach((control) => { control.disabled = true; });
      error.hidden = true;
      try {
        render(await api(path, { method, body }));
        status.focus();
      } catch (failure) {
        error.textContent = failure.message || 'Sender settings could not be changed.';
        error.hidden = false;
        controls.forEach((control, index) => { control.disabled = disabledBefore[index]; });
        trigger.focus();
        if (failure.code === 'invitation_sender_changed') {
          onReadiness(false);
          content.append(h('button', { type: 'button', 'data-reload-sender': '', class: 'button button-secondary', onclick: () => load(true) }, 'Reload sender settings'));
        }
      }
    }
  }
}
