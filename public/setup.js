import { h, api, applyAgencyBranding } from './shared.js';

const app = document.getElementById('app');
try {
  const session = await api('/api/session');
  applyAgencyBranding(session, { pageLabel: 'Owner setup' });
  app.replaceChildren(
    h('h1', {}, 'Agency owner setup is unavailable'),
    h('p', {}, 'This deployment has no configured agency service or supported owner-provisioning workflow. Staff access cannot be enabled here.'),
    h('a', { href: '/signin.html' }, 'Back to staff sign-in'),
  );
} catch {
  app.replaceChildren(h('h1', {}, 'Owner setup unavailable'), h('p', { role: 'alert' }, 'Could not load the agency setup status. Refresh the page to try again.'));
}
