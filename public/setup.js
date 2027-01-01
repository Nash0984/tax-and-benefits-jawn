import { h, api, applyAgencyBranding } from './shared.js';

const app = document.getElementById('app');
try {
  const session = await api('/api/session');
  applyAgencyBranding(session, { pageLabel: 'Owner setup' });
  app.replaceChildren(
    h('h1', {}, 'No agency is set up here yet'),
    h('p', {}, h('a', { href: '/platform-owner.html' }, 'Platform owner sign in')),
    h('a', { href: '/signin.html' }, 'Back to staff sign-in'),
  );
} catch {
  app.replaceChildren(h('h1', {}, 'Owner setup unavailable'), h('p', { role: 'alert' }, 'Could not load the agency setup status. Refresh the page to try again.'));
}
