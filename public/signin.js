// Staff sign-in. After sign-in, a person with a temporary password must choose a new one before anything else.
import { h, api, applyAgencyBranding } from './shared.js';
import { safeReturnPath } from './safeReturnPath.js';

const app = document.getElementById('app');
const params = new URLSearchParams(window.location.search);
const next = safeReturnPath(params.get('next'));

const field = (id, label, input, hint) => h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
const message = (title, text) => h('div', { class: 'message message-error', role: 'alert' }, h('strong', {}, title), h('p', {}, text));

function navigateToReturnPage() {
  const origin = window.location.origin;
  const destination = new URL(next, origin);
  const path = destination.origin === origin ? destination.pathname : '/caseworker.html';
  window.history.replaceState(null, '', path);
  window.location.reload();
}

function signInForm() {
  const out = h('div', { 'aria-live': 'polite' });
  const username = h('input', { class: 'input input-wide', id: 'username', name: 'username', type: 'text', autocomplete: 'username', required: true });
  const password = h('input', { class: 'input input-wide', id: 'password', name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const form = h('form', {}, field('username', 'Username', username), field('password', 'Password', password), h('div', { class: 'button-row' }, h('button', { class: 'button', type: 'submit' }, 'Sign in')), out);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const { user } = await api('/api/auth/signin', { method: 'POST', body: { username: username.value, password: password.value } });
      if (user.mustChangePassword) await showChange(password.value);
      else navigateToReturnPage();
    } catch (error) {
      password.value = '';
      out.replaceChildren(message('Could not sign in', error.message));
    }
  });
  return form;
}

async function currentMinimumLength() {
  try {
    const { minimumLength } = await api('/api/auth/password-policy');
    return Number.isInteger(minimumLength) ? minimumLength : 8;
  } catch {
    return 8;
  }
}

async function showChange(knownPassword) {
  const minimumLength = await currentMinimumLength();
  const out = h('div', { 'aria-live': 'polite' });
  const current = knownPassword === undefined ? h('input', { class: 'input input-wide', id: 'current-password', type: 'password', autocomplete: 'current-password', required: true }) : null;
  const fresh = h('input', { class: 'input input-wide', id: 'new-password', type: 'password', autocomplete: 'new-password', required: true, minlength: minimumLength });
  const again = h('input', { class: 'input input-wide', id: 'again', type: 'password', autocomplete: 'new-password', required: true, minlength: minimumLength });
  const form = h('form', {}, h('h1', {}, 'Choose a new password'),
    h('p', { class: 'section-note' }, 'Your password was set by an admin. Pick one only you know.'),
    current ? field('current-password', 'Temporary password', current) : null,
    field('new-password', 'New password', fresh, `At least ${minimumLength} characters. It must not contain your username.`),
    field('again', 'Type it again', again),
    h('div', { class: 'button-row' }, h('button', { class: 'button', type: 'submit' }, 'Save and continue')), out);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (fresh.value !== again.value) { out.replaceChildren(message('Not saved', 'The two passwords differ.')); return; }
    try {
      await api('/api/auth/password', { method: 'POST', body: { currentPassword: current ? current.value : knownPassword, newPassword: fresh.value } });
      navigateToReturnPage();
    } catch (error) {
      out.replaceChildren(message('Not saved', error.message));
    }
  });
  app.replaceChildren(form);
  fresh.focus();
}

const session = await api('/api/session');
applyAgencyBranding(session, { pageLabel: 'Staff sign in' });
if (session.user && !session.user.mustChangePassword) navigateToReturnPage();
else if (session.user) await showChange(undefined);
else app.replaceChildren(h('h1', {}, 'Staff sign in'), signInForm(), ...(session.ownerSetupRequired ? [
  h('section', { class: 'section' }, h('h2', {}, 'Agency owner setup is unavailable'),
    h('p', {}, 'This deployment has no configured agency service or supported owner-provisioning workflow. Staff access cannot be enabled here.')),
] : []));
