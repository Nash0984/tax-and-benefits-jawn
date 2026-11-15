// Shared responsive navigation. The existing controls and permission checks stay
// in place; this module changes only their presentation and keyboard behavior.
const headers = new WeakSet();
const queues = new WeakSet();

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
  tools.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mobile.matches) {
      sync();
      toggle.focus();
    }
  });
  mobile.addEventListener('change', () => {
    const hadFocus = tools.contains(document.activeElement);
    sync();
    if (hadFocus && mobile.matches) toggle.focus();
  });
  sync();
}

export function installQueueNavigation() {
  const list = document.getElementById('queue-list');
  const detail = document.getElementById('detail');
  if (!list || !detail || queues.has(list)) return;
  queues.add(list);
  const mobile = window.matchMedia('(max-width: 760px)');
  const toggle = disclosureButton('Show review queue', list.id);
  toggle.classList.add('queue-toggle');
  list.before(toggle);
  let expanded = !list.querySelector('[aria-current="true"]');
  let userSelected = false;
  const sync = () => {
    list.hidden = mobile.matches && !expanded;
    toggle.hidden = !mobile.matches || !list.querySelector('.queue-row');
    toggle.setAttribute('aria-expanded', String(!list.hidden));
    toggle.textContent = expanded ? 'Hide review queue' : 'Show review queue';
  };
  toggle.addEventListener('click', () => {
    userSelected = true;
    expanded = !expanded;
    sync();
  });
  list.addEventListener('click', (event) => {
    if (!mobile.matches || !event.target.closest('.queue-row')) return;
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
