import { api, h } from './shared.js';

export function mountReferencePublishers(target, endpoint, platform = false) {
  const path = `${endpoint}/publishers`;
  const status = h('p', { role: 'status' });
  const pane = h('div');
  const button = (label, options) => h('button', { type: 'button', class: 'button button-secondary', ...options }, label);
  const field = (label, control) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
  const load = async () => {
    try {
      const { publishers, eligible } = await api(path);
      const control = platform
        ? h('input', { id: 'policy-publisher', type: 'email', class: 'input input-wide', maxlength: 254, required: true })
        : h('select', { id: 'policy-publisher', class: 'input input-wide', required: true },
          h('option', { value: '' }, 'Choose a staff member'),
          eligible.filter(({ username }) => !publishers.some(({ label }) => label === username))
            .map(({ username, displayName }) => h('option', { value: username }, `${displayName} (${username})`)));
      const label = h('input', { id: 'policy-publisher-label', class: 'input input-wide', required: true, minlength: 3, maxlength: 100 });
      const grant = button('Grant policy publishing', { type: 'submit' });
      pane.replaceChildren(h('form', { class: 'pp-form', onsubmit: async (event) => {
        event.preventDefault();
        grant.disabled = true;
        status.textContent = '';
        try {
          await api(path, { method: 'POST',
            body: platform ? { email: control.value, label: label.value } : { username: control.value } });
          await load();
          status.textContent = 'Policy publishing granted.';
        } catch (error) { status.textContent = error.message; grant.disabled = false; }
      } }, field(platform ? 'Verified sign-in email' : 'Agency staff member', control),
      platform ? field('Display label (not an email address)', label) : null, grant),
      publishers.length ? h('ul', {}, publishers.map(({ id, label: name }) =>
        h('li', {}, h('strong', {}, name), ' ', button('Revoke publishing', { 'aria-label': `Revoke publishing for ${name}`, onclick: async (event) => {
          event.currentTarget.disabled = true;
          try {
            await api(`${path}/${id}/revoke`, { method: 'POST', body: {} });
            await load();
            status.textContent = 'Policy publishing revoked.';
          } catch (error) { status.textContent = error.message; await load(); }
        } })))) : h('p', {}, 'No additional policy publishers are assigned.'));
    } catch (error) {
      pane.replaceChildren(h('p', { role: 'alert' }, error.message), button('Retry loading publishing access', { onclick: load }));
    }
  };
  target.replaceChildren(pane, status);
  load();
}
