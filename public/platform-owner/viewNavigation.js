export const OWNER_TASKS = [
  ['overview', 'Overview'],
  ['workspaces', 'Agencies'],
  ['communications', 'Communications'],
  ['rules-sources', 'Rules & sources'],
  ['access-history', 'Access history'],
];

export function createOwnerTaskNavigation(h, root, { canManageOwners = false } = {}) {
  const tasks = canManageOwners ? [...OWNER_TASKS, ['owner-accounts', 'Owner accounts']] : OWNER_TASKS;
  const navigation = h('nav', { class: 'owner-task-nav', 'aria-label': 'Platform owner tasks' },
    ...tasks.map(([id, label]) => h('a', {
      href: `#${id}`,
      class: 'owner-task-link',
      'data-owner-view-link': id,
    }, label)));

  function syncOwnerTaskView(moveFocus = false) {
    const requested = window.location.hash.slice(1);
    const active = tasks.some(([id]) => id === requested) ? requested : 'overview';
    const views = [...root.querySelectorAll('[data-owner-view]')];
    views.forEach((view) => {
      view.hidden = view.dataset.ownerView !== active;
    });
    navigation.querySelectorAll('[data-owner-view-link]').forEach((link) => {
      if (link.dataset.ownerViewLink === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (!requested) history.replaceState(null, '', `${window.location.pathname}${window.location.search}#overview`);
    if (moveFocus) {
      const activeView = views.find((view) => view.dataset.ownerView === active);
      const heading = activeView?.querySelector('h1, h2, h3');
      if (heading) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      }
      window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }

  window.addEventListener('hashchange', () => syncOwnerTaskView(true));
  return { navigation, syncOwnerTaskView };
}
