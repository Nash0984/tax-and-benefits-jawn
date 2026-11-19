import { api, applyAgencyBranding, h, requireStaff, wireSignOut } from './shared.js';
import { mountAgencyBrandingEditor } from './agencyBrandingEditor.js';

const loading = document.getElementById('branding-loading');
const page = document.getElementById('agency-branding-page');
const root = document.getElementById('agency-branding-editor');

async function start() {
  try {
    const session = await requireStaff();
    applyAgencyBranding(session);
    wireSignOut(document.getElementById('sign-out'));
    loading.hidden = true;
    page.hidden = false;
    if (session.user?.role !== 'admin') {
      root.replaceChildren(h('section', { class: 'message message-warning', role: 'alert' },
        h('strong', {}, 'Agency administrator access required'),
        h('p', {}, 'Only this agency’s administrators can change its public identity. Ask an agency administrator if you need help.')));
      return;
    }
    document.getElementById('agency-branding-admin-note').textContent = session.platformAccess
      ? `You are viewing ${session.agencyName} with reason-coded, time-limited platform-owner access. This change remains scoped to this agency.`
      : 'These settings apply only to this agency. Names, logos, and colors do not change access permissions, program identifiers, rules, or case records.';
    await mountAgencyBrandingEditor(root);
  } catch (error) {
    loading.hidden = true;
    page.hidden = false;
    root.replaceChildren(h('section', { class: 'message message-error', role: 'alert' },
      h('strong', {}, 'Agency branding could not be loaded'),
      h('p', {}, error.message || 'Refresh this page and try again.')));
  }
}

start();
