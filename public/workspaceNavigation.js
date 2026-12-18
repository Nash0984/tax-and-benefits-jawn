import {
  navigationDestinations,
  primaryNavigationDestinations,
  groupDestinations,
  isCurrentDestination,
} from './navigationDestinations.js';
// Shared navigation changes presentation only; server permissions remain authoritative.
const queues = new WeakSet();
let closeOnOutsideClickWired = false;

function wireOutsideClickDismissal() {
  if (closeOnOutsideClickWired) return;
  closeOnOutsideClickWired = true;
  document.addEventListener('click', (event) => {
    for (const disclosure of document.querySelectorAll('details.workspace-navigation[open]')) {
      if (!disclosure.contains(event.target)) disclosure.open = false;
    }
  });
}

export function installWorkspaceDestinations(tools, session) {
  if (!tools) return;
  wireOutsideClickDismissal();
  // Keep identity/sign-out controls and their handlers; replace independently
  // assembled header links with the same role-aware destinations on every page.
  tools.querySelector('.workspace-quick-links')?.remove();
  tools.querySelector('.workspace-navigation')?.remove();
  let retained = tools.querySelector('[data-original-header-links]');
  if (!retained) {
    retained = document.createElement('div');
    retained.dataset.originalHeaderLinks = '';
    retained.hidden = true;
     [...tools.children].filter((node) => node.tagName === 'A').forEach((link) => {
       if (link.id === 'vita-practice-link') link.remove();
       else if (link.id !== 'interview-unified-nav') retained.append(link);
     });
    tools.append(retained);
  }
  const destinations = navigationDestinations(session, location.pathname);
  const quickLinks = document.createElement('div');
  quickLinks.className = 'workspace-quick-links';
  for (const item of primaryNavigationDestinations(destinations)) {
    const link = document.createElement('a');
    link.className = 'banner-link workspace-quick-link';
    link.href = item.href;
    link.textContent = item.shortTitle;
    if (isCurrentDestination(item, location.pathname, location.search)) link.setAttribute('aria-current', 'page');
    quickLinks.append(link);
  }
  const disclosure = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Navigate';
  disclosure.className = 'workspace-navigation';
  const nav = document.createElement(tools.tagName === 'NAV' ? 'div' : 'nav');
  nav.className = 'workspace-destinations';
  nav.setAttribute('aria-label', 'Page navigation');
  for (const group of groupDestinations(destinations)) {
    const section = document.createElement('section');
    const heading = document.createElement('p');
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
      const label = document.createElement('span');
      link.className = 'banner-link workspace-nav-link';
      link.href = item.href;
      label.className = 'workspace-nav-title';
      label.textContent = item.title;
      link.append(label);
      if (item.description) {
        const desc = document.createElement('span');
        desc.className = 'workspace-nav-desc';
        desc.textContent = item.description;
        link.append(desc);
      }
      if (item.id === 'home' && !document.getElementById('choose-workspace-link')) link.id = 'choose-workspace-link';
      if (item.id === 'vita-test') link.id = 'vita-practice-link';
      if (isCurrentDestination(item, location.pathname, location.search)) link.setAttribute('aria-current', 'page');
      row.append(link);
      list.append(row);
    }
    section.append(heading, list);
    nav.append(section);
  }
  disclosure.append(summary, nav);
  tools.prepend(quickLinks, disclosure);
  disclosure.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && disclosure.open) {
      disclosure.open = false;
      summary.focus();
    }
  });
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
