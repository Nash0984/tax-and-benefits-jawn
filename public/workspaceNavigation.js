import { navigationDestinations, groupDestinations, isCurrentDestination } from './navigationDestinations.js';
// Shared responsive navigation. The existing controls and permission checks stay
// in place; this module changes only their presentation and keyboard behavior.
const headers = new WeakSet();
const queues = new WeakSet();

export function installWorkspaceDestinations(tools, session) {
  if (!tools) return;
  // Keep identity/sign-out controls and their handlers; replace independently
  // assembled header links with the same role-aware destinations on every page.
  tools.querySelector('.workspace-destinations')?.remove();
  let retained = tools.querySelector('[data-original-header-links]');
  if (!retained) {
    retained = document.createElement('div');
    retained.dataset.originalHeaderLinks = '';
    retained.hidden = true;
     [...tools.children].filter((node) => node.tagName === 'A').forEach((link) => {
       if (link.id === 'vita-practice-link') link.remove();
       else retained.append(link);
     });
    tools.append(retained);
  }
  const nav = document.createElement(tools.tagName === 'NAV' ? 'div' : 'nav');
  nav.className = 'workspace-destinations';
   nav.setAttribute('aria-label', 'Task navigation');
   for (const group of groupDestinations(navigationDestinations(session, location.pathname))) {
     const section = document.createElement('section');
     const heading = document.createElement('h2');
     const list = document.createElement('ul');
     heading.className = 'workspace-nav-heading';
     heading.id = `workspace-nav-${group.id}`;
     heading.textContent = group.title;
     section.className = 'workspace-nav-group';
     section.setAttribute('aria-labelledby', heading.id);
     list.className = 'workspace-nav-list';
     for (const item of group.items) {
       const link = document.createElement('a');
       const row = document.createElement('li');
       link.className = 'banner-link workspace-nav-link';
       link.href = item.href;
       link.textContent = item.title;
       if (item.id === 'home' && !document.getElementById('choose-workspace-link')) link.id = 'choose-workspace-link';
       if (item.id === 'vita-test') link.id = 'vita-practice-link';
       if (isCurrentDestination(item, location.pathname, location.search)) link.setAttribute('aria-current', 'page');
       row.append(link);
       list.append(row);
     }
     section.append(heading, list);
     nav.append(section);
  }
  tools.prepend(nav);
  const title = document.querySelector('.banner-title');
  if (title && !title.id) title.id = 'workspace-page-title';
}

function disclosureButton(label, controls) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'usa-button usa-button--outline button button-secondary';
  button.textContent = label;
  button.setAttribute('aria-controls', controls);
  button.setAttribute('aria-expanded', 'false');
  return button;
}

export function installHeaderNavigation(tools) {
  if (!tools || headers.has(tools) || tools.querySelectorAll('a,button').length < 3) return;
  headers.add(tools);
  const mobile = window.matchMedia('(max-width: 760px)');
  if (!tools.id) tools.id = 'workspace-header-actions';
  const toggle = disclosureButton('Menu', tools.id);
  toggle.className = 'usa-button usa-button--outline usa-button--inverse banner-button banner-menu-toggle';
  tools.before(toggle);
  tools.classList.add('workspace-header-actions');
  const sync = (open = false) => {
    tools.hidden = mobile.matches && !open;
    toggle.hidden = !mobile.matches;
    toggle.setAttribute('aria-expanded', String(mobile.matches && open));
    toggle.textContent = open ? 'Close menu' : 'Menu';
  };
  toggle.addEventListener('click', () => sync(toggle.getAttribute('aria-expanded') !== 'true'));
  const dismissWithEscape = (event) => {
    if (event.key === 'Escape' && mobile.matches) {
      sync();
      toggle.focus();
    }
  };
  tools.addEventListener('keydown', dismissWithEscape);
  toggle.addEventListener('keydown', dismissWithEscape);
  mobile.addEventListener('change', () => {
    const hadFocus = tools.contains(document.activeElement);
    sync();
    if (hadFocus && mobile.matches) toggle.focus();
  });
  sync();
}

export function installQueueNavigation({ listId = 'queue-list', detailId = 'detail', rowSelector = '.queue-row', label = 'review queue' } = {}) {
  const list = document.getElementById(listId);
  const detail = document.getElementById(detailId);
  if (!list || !detail || queues.has(list)) return;
  queues.add(list);
  const mobile = window.matchMedia('(max-width: 760px)');
  const toggle = disclosureButton(`Show ${label}`, list.id);
  toggle.classList.add('queue-toggle');
  list.before(toggle);
  let expanded = !list.querySelector('[aria-current="true"]');
  let userSelected = false;
  const sync = () => {
    list.hidden = mobile.matches && !expanded;
    toggle.hidden = !mobile.matches || !list.querySelector(rowSelector);
    toggle.setAttribute('aria-expanded', String(!list.hidden));
    toggle.textContent = expanded ? `Hide ${label}` : `Show ${label}`;
  };
  toggle.addEventListener('click', () => {
    userSelected = true;
    expanded = !expanded;
    sync();
  });
  list.addEventListener('click', (event) => {
    if (!mobile.matches || !event.target.closest(rowSelector)) return;
    userSelected = true;
    expanded = false;
    sync();
    requestAnimationFrame(() => {
      detail.setAttribute('tabindex', '-1');
      detail.focus({ preventScroll: true });
      detail.scrollIntoView({ block: 'start' });
    });
  });
  new MutationObserver(() => {
    if (!userSelected && list.querySelector('[aria-current="true"]')) expanded = false;
    sync();
  }).observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  mobile.addEventListener('change', sync);
  sync();
}
