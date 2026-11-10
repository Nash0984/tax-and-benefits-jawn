import { h, api, applyAgencyBranding } from './shared.js';

const app = document.getElementById('app');
const field = (id, label, input, hint) => h('div', { class: 'field' },
  h('label', { for: id }, label), input, hint ? h('span', { class: 'hint', id: `${id}-hint` }, hint) : null);
const input = (id, props) => h('input', { class: 'input input-wide', id, name: id, required: true, ...props });

try {
  const session = await api('/api/session');
  applyAgencyBranding(session);
  document.getElementById('agency-title').textContent = `${session.agencyName} owner setup`;
  if (!session.ownerSetupRequired) {
    app.replaceChildren(h('h1', {}, 'Owner setup is complete'), h('p', {}, 'This agency already has an owner. No additional owner can be registered.'),
      h('a', { href: '/signin.html' }, 'Go to staff sign-in'));
  } else {
    const code = input('setup-code', { type: 'password', autocomplete: 'off', maxlength: 43, spellcheck: 'false' });
    const username = input('owner-username', { autocomplete: 'username', pattern: '[a-z0-9][a-z0-9._-]{2,31}', minlength: 3, maxlength: 32, autocapitalize: 'none', spellcheck: 'false', 'aria-describedby': 'owner-username-hint' });
    const name = input('owner-name', { autocomplete: 'nickname', maxlength: 100 });
    const password = input('owner-password', { type: 'password', autocomplete: 'new-password', minlength: 12, maxlength: 200, 'aria-describedby': 'owner-password-hint' });
    const confirm = input('owner-confirm', { type: 'password', autocomplete: 'new-password', minlength: 12, maxlength: 200, 'aria-describedby': 'owner-error' });
    const submit = h('button', { type: 'submit', class: 'button' }, 'Create owner account');
    const out = h('div', { id: 'owner-error', 'aria-live': 'polite' });
    const form = h('form', {},
      field('setup-code', 'Private setup code', code),
      field('owner-username', 'Owner username', username, '3–32 lowercase letters, numbers, dots, dashes, or underscores.'),
      field('owner-name', 'Display name', name),
      field('owner-password', 'Choose a password', password, 'At least 12 characters. Do not include your username.'),
      field('owner-confirm', 'Confirm password', confirm), out, submit);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      out.replaceChildren();
      confirm.removeAttribute('aria-invalid');
      if (password.value !== confirm.value) {
        confirm.setAttribute('aria-invalid', 'true');
        out.replaceChildren(h('p', { role: 'alert', class: 'message message-error' }, 'The passwords do not match.'));
        confirm.focus();
        return;
      }
      submit.disabled = true;
      try {
        await api('/api/auth/setup-owner', { method: 'POST', body: { code: code.value, username: username.value, displayName: name.value, password: password.value } });
        code.value = password.value = confirm.value = '';
        app.replaceChildren(h('h1', { tabindex: '-1' }, 'Your owner account is ready'),
          h('p', {}, 'You are signed in as this agency’s owner, with administrator access. Owner registration is now closed.'),
          h('a', { class: 'button', href: '/caseworker.html' }, 'Open the caseworker workspace'));
        app.querySelector('h1').focus();
      } catch (error) {
        password.value = confirm.value = '';
        out.replaceChildren(h('p', { role: 'alert', class: 'message message-error' }, error.message),
          h('p', {}, 'If setup succeeded but the connection was interrupted, try signing in instead.'),
          h('a', { href: '/signin.html' }, 'Staff sign-in'));
      } finally {
        submit.disabled = false;
      }
    });
    app.replaceChildren(h('h1', {}, 'Set up the agency owner'),
      h('p', {}, 'The first account you create here becomes this agency’s owner and administrator. A public visitor cannot register without a private setup code.'),
      h('details', {}, h('summary', {}, 'Get a private setup code'),
        h('p', {}, 'In your private project Shell, run this command for the agency shown above. The code lasts 30 minutes and works once.'),
        h('p', {}, h('code', {}, `node scripts/staff-admin.js setup-owner --agency ${session.agencyId}`)),
        h('p', {}, 'Already have an administrator account? Keep its password and records: use the private Shell command assign-owner USERNAME with the same --agency value instead.')),
      form, h('p', {}, h('a', { href: '/signin.html' }, 'Back to staff sign-in')));
  }
} catch {
  app.replaceChildren(h('h1', {}, 'Owner setup unavailable'), h('p', { role: 'alert' }, 'Could not load the agency setup status. Refresh the page to try again.'));
}
