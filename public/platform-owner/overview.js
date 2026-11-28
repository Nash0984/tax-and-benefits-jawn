import { api, h } from '/shared.js';
import { notice } from './ui.js';

// The first owner screen: whether the app works and what is left to set up.
// It only reads /api/platform/overview; every action links to an existing tab.
export function overviewSection() {
  const body = h('div', { class: 'owner-overview-body', 'aria-live': 'polite', 'aria-busy': 'true' },
    h('p', { class: 'owner-section-copy' }, 'Checking the app…'));

  function checkRow(check) {
    return h('li', { class: `owner-check owner-check-${check.ok ? 'ok' : 'problem'}`, 'data-check': check.id },
      h('span', { class: 'owner-check-mark', 'aria-hidden': 'true' }, check.ok ? '✓' : '!'),
      h('div', {},
        h('strong', {}, `${check.label}: ${check.ok ? 'OK' : 'Needs attention'}`),
        h('p', {}, check.detail)));
  }

  function stepCard(step) {
    return h('li', { class: 'owner-next-step', 'data-step': step.id },
      h('strong', {}, step.title),
      h('p', {}, step.detail),
      step.agencies?.length ? h('p', { class: 'owner-next-step-list' },
        `Agencies: ${step.agencies.map((agency) => agency.displayName).join(', ')}.`) : null,
      step.command ? h('div', { class: 'owner-next-step-command' },
        h('span', {}, 'Run this in the Replit Shell, using one agency ID from the Agencies tab:'),
        h('code', {}, step.command)) : null,
      h('a', { class: 'owner-next-step-link', href: '#workspaces' }, 'Open the Agencies tab'));
  }

  async function load() {
    body.setAttribute('aria-busy', 'true');
    try {
      const overview = await api('/api/platform/overview');
      const problems = overview.checks.filter((check) => !check.ok).length;
      body.replaceChildren(
        h('p', { class: `owner-overview-summary owner-overview-summary-${problems ? 'problem' : 'ok'}`, role: 'status' },
          problems ? `${problems} check${problems === 1 ? ' needs' : 's need'} attention.` : 'The app is working.'),
        h('ul', { class: 'owner-checks' }, ...overview.checks.map(checkRow)),
        h('h3', { class: 'owner-next-title' }, 'What to set up next'),
        overview.nextSteps.length
          ? h('ol', { class: 'owner-next-steps' }, ...overview.nextSteps.map(stepCard))
          : h('p', { class: 'owner-section-copy' }, 'Nothing is waiting. Every agency has a manager.'),
        h('p', { class: 'owner-overview-asof' }, `Checked for ${overview.asOf}.`));
    } catch (error) {
      body.replaceChildren(notice(error.message || 'The app check could not run. Try again.'));
    }
    body.setAttribute('aria-busy', 'false');
  }

  const refresh = h('button', { type: 'button', class: 'button button-secondary', id: 'owner-overview-refresh' }, 'Check again');
  refresh.addEventListener('click', load);
  load();
  return h('section', { class: 'owner-card owner-overview-card', 'aria-labelledby': 'owner-overview-title' },
    h('div', { class: 'owner-section-heading' },
      h('div', {}, h('span', { class: 'owner-kicker' }, 'START HERE'), h('h2', { id: 'owner-overview-title' }, 'Is the app working?')),
      refresh),
    body);
}
