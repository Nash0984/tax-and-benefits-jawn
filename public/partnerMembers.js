import { api, formatDateTime, h } from './shared.js';

function field(id, label, control, hint) {
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    control,
    hint ? h('span', { class: 'hint' }, hint) : null);
}

export function partnerMemberManagement(partner, agencyId) {
  const content = h('div', { class: 'disclosure-body' });
  const resultOutput = h('div', { id: `partner-invite-status-${partner.id}`, role: 'status', 'aria-live': 'polite' });
  const root = h('details', { class: 'disclosure' },
    h('summary', {}, `Manage access for ${partner.name}`), content, resultOutput);

  async function load(messageText = '') {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading partner staff access…'));
    try {
      const data = await api(`/api/admin/partners/${encodeURIComponent(partner.id)}/members`);
      const memberList = data.members.length ? h('ul', { class: 'file-list' },
        ...data.members.map((member) => {
          const status = h('span', { role: 'status' });
          const next = member.status === 'active' ? 'disabled' : 'active';
          const change = h('button', {
            type: 'button',
            class: 'button button-secondary',
            onclick: async () => {
              if (!window.confirm(`${next === 'disabled' ? 'Disable' : 'Restore'} ${member.displayName}’s access to ${partner.name}?`)) return;
              change.disabled = true;
              status.textContent = '';
              try {
                await api(`/api/admin/partners/${encodeURIComponent(partner.id)}/members/${encodeURIComponent(member.id)}/status`, {
                  method: 'POST', body: { status: next },
                });
                await load();
              } catch (error) {
                status.textContent = error.message;
                change.disabled = false;
              }
            },
          }, next === 'disabled' ? 'Disable access' : 'Restore access');
          return h('li', {},
            h('strong', {}, member.displayName),
            ` · ${member.status} · joined ${formatDateTime(member.joinedAt)}`,
            change, status);
        })) : h('p', { role: 'status' }, 'No partner staff accounts are linked yet.');

      const invitationList = data.invitations.length ? h('ul', { class: 'file-list' },
        ...data.invitations.map((invitation) => {
          const status = h('span', { role: 'status' });
          const cancel = h('button', {
            type: 'button',
            class: 'button button-secondary',
            onclick: async () => {
              if (!window.confirm('Cancel this unused partner invitation?')) return;
              cancel.disabled = true;
              try {
                await api(`/api/admin/partners/${encodeURIComponent(partner.id)}/invitations/${encodeURIComponent(invitation.id)}/cancel`, {
                  method: 'POST', body: {},
                });
                await load();
              } catch (error) {
                status.textContent = error.message;
                cancel.disabled = false;
              }
            },
          }, 'Cancel invitation');
          return h('li', {},
            `Invitation issued ${formatDateTime(invitation.issuedAt)} · expires ${formatDateTime(invitation.expiresAt)} `,
            cancel, status);
        })) : null;

      const email = h('input', {
        class: 'input input-wide',
        id: `partner-invite-email-${partner.id}`,
        type: 'email',
        name: 'inviteEmail',
        autoComplete: 'email',
        required: true,
        maxLength: 254,
      });
      const verified = h('input', { type: 'checkbox', id: `partner-invite-verified-${partner.id}`, required: true });
      const submit = h('button', { class: 'button', type: 'submit', disabled: partner.status !== 'approved' }, 'Issue one-time invitation');
      const form = h('form', {
        onsubmit: async (event) => {
          event.preventDefault();
          submit.disabled = true;
          resultOutput.setAttribute('role', 'status');
          resultOutput.textContent = 'Creating an invitation…';
          try {
            const recipient = email.value;
            const invitation = await api(`/api/admin/partners/${encodeURIComponent(partner.id)}/invitations`, {
              method: 'POST',
              body: { inviteEmail: email.value, identityVerified: verified.checked },
            });
            form.reset();
            await load();
            const accessUrl = new URL(`/partner-access?agency=${encodeURIComponent(agencyId)}`, window.location.origin);
            const codeField = h('input', {
              class: 'input input-wide',
              id: `partner-invite-code-${partner.id}`,
              type: 'text',
              readOnly: true,
              value: invitation.code,
              autoComplete: 'off',
              'aria-label': 'One-time partner invitation code',
            });
            const copy = h('button', {
              class: 'button button-secondary',
              type: 'button',
              onclick: async () => {
                try {
                  await navigator.clipboard.writeText(invitation.code);
                  resultOutput.setAttribute('role', 'status');
                  resultOutput.textContent = 'Code copied. Share it only with the verified partner staff member.';
                } catch {
                  resultOutput.textContent = 'Select and copy the code, then share it only with the verified partner staff member.';
                  codeField.focus();
                  codeField.select();
                }
              },
            }, 'Copy code');
            resultOutput.replaceChildren(
              h('p', {}, `Invitation created for ${recipient}. The code expires in 30 minutes and can only be accepted from an account with the verified address.`),
              field(`partner-invite-code-${partner.id}`, 'One-time invitation code', codeField,
                `Expires ${formatDateTime(invitation.expiresAt)}. It works once and only with the verified email above.`),
              h('p', {}, 'Send the code to that person through your agency’s approved channel. The code is not included in the access link.'),
              h('a', { href: accessUrl.href }, 'Partner invitation access page'),
              copy,
            );
            resultOutput.setAttribute('role', 'status');
          } catch (error) {
            resultOutput.setAttribute('role', 'alert');
            resultOutput.textContent = error.message;
          } finally {
            submit.disabled = false;
          }
        },
      },
      field(`partner-invite-email-${partner.id}`, 'Partner staff work email', email),
      h('label', { class: 'check', for: `partner-invite-verified-${partner.id}` },
        verified, 'I verified that this person is authorized by the partner organization.'),
      submit);

      content.replaceChildren(
        messageText ? h('p', { class: 'message message-success', role: 'status' }, messageText) : null,
        h('h4', {}, 'Partner staff accounts'),
        memberList,
        h('h4', {}, 'Pending invitations'),
        invitationList ?? h('p', { role: 'status' }, 'No invitations are waiting to be accepted.'),
        h('h4', {}, 'Invite a partner staff member'),
        partner.status !== 'approved' ? h('p', { class: 'message message-warning', role: 'status' }, 'Restore this organization before issuing invitations.') : null,
        h('p', {}, 'The person must use their own account with this as its primary verified email address.'),
        form,
      );
    } catch (error) {
      content.replaceChildren(h('p', { role: 'alert' }, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => load() }, 'Retry'));
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  root.addEventListener('toggle', () => {
    if (root.open && !root.dataset.loaded) {
      root.dataset.loaded = 'true';
      void load();
    }
  });
  return root;
}
