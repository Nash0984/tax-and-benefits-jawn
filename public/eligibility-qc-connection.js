import { h, api, applyAgencyBranding, requireStaff, wireSignOut } from './shared.js';

const path = '/api/admin/eligibility-qc-connection';
const workspace = document.getElementById('qc-workspace');
const feedback = document.getElementById('qc-status');
const status = (text, error = false) => {
  feedback.textContent = text;
  feedback.classList.toggle('pc-status-error', error);
};
const button = (label, extra = {}) => h('button', { type: 'button', class: 'button button-secondary', ...extra }, label);

function render(state) {
  async function update(route, body, message, submitter) {
    const controls = [...workspace.querySelectorAll('button')];
    controls.forEach((control) => { control.disabled = true; });
    status('Saving…');
    try {
      render(await api(route, { method: 'PUT', body }));
      document.getElementById(submitter.id)?.focus();
      status(message);
    } catch (error) {
      status(error.message, true);
      controls.forEach((control) => { control.disabled = false; });
    }
  }
  const label = h('input', { id: 'connection-name', class: 'input input-wide', value: state.label, maxlength: 80, required: true });
  const paused = h('input', { type: 'checkbox', checked: state.paused });
  const save = button('Save connection settings', { id: 'save-connection', type: 'submit' });
  const settings = h('form', { onsubmit: (event) => {
    event.preventDefault();
    void update(path, { label: label.value, paused: paused.checked, version: state.version }, 'Connection settings saved.', save);
  } },
  h('div', { class: 'field' }, h('label', { for: 'connection-name' }, 'Name staff see'), label),
  h('label', { class: 'check-row' }, paused, ' Pause new links'),
  h('p', {}, 'Pausing prevents new links. It does not remove findings or stop work on existing corrections.'),
  save);
  const staff = state.staff.map(({ id, displayName, operator, supervisor, eligible }) => {
    const controls = [
      ['operator', operator, 'release operator'],
      ['supervisor', supervisor, 'follow-up supervisor'],
    ].filter(([, granted]) => granted || eligible).map(([permission, granted, description]) => {
      const label = `${granted ? 'Remove' : 'Grant'} ${description} access`;
      const change = button(label, { id: `qc-${permission}-${id}`, 'aria-label': `${label} for ${displayName}` });
      change.addEventListener('click', () => { void update(`${path}/access`, { staffId: id, permission, granted: !granted },
        `${description === 'release operator' ? 'Release operator' : 'Follow-up supervisor'} access updated.`, change); });
      return change;
    });
    return h('li', { class: 'pc-rule' }, h('h3', {}, displayName), h('p', {},
      `${operator ? 'Release operator.' : 'Not a release operator.'} ${supervisor ? 'Follow-up supervisor.' : 'Not a follow-up supervisor.'}`),
    h('div', { class: 'pc-actions' }, ...controls));
  });
  workspace.replaceChildren(h('section', { class: 'pc-panel' }, h('h2', {}, 'Approved connection'),
    state.configured ? settings : h('p', {}, 'No approved connection is set up. Ask your agency’s systems team to set up the secure source. Do not enter credentials here.')),
  h('section', { class: 'pc-panel' }, h('h2', {}, 'Staff access'),
    h('p', {}, 'Release operators check case matches and link findings. Follow-up supervisors assign work and verify the recorded payment. Staff need a SNAP assignment before you can grant access.'),
    staff.length ? h('ul', { class: 'usa-list' }, ...staff) : h('p', {}, 'No eligible SNAP staff accounts found.')));
}

async function start() {
  const session = await requireStaff();
  applyAgencyBranding(session);
  document.getElementById('staff-name').textContent = session.user.displayName;
  wireSignOut(document.getElementById('sign-out'));
  render(await api(path));
}

start().catch((error) => status(error.message, true));
