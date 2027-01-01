import { api, h } from './shared.js';

const PATH = '/api/admin/settings/password-minimum-length';

// Shown to the owner only. A change applies to new or changed passwords and never signs anyone out.
export async function mountPasswordPolicySetting(root) {
  const status = h('p', { id: 'password-length-status', role: 'status', tabindex: '-1' }, 'Loading…');
  const content = h('div', {});
  (root.querySelector('.fold-body') ?? root).append(status, content);
  root.hidden = false;
  try {
    render(await api(PATH));
  } catch {
    status.textContent = 'The password setting could not be loaded.';
  }

  function render(settings) {
    status.textContent = `Current minimum: ${settings.minimumLength} characters.`;
    const input = h('input', {
      id: 'password-minimum-length', name: 'minimumLength', type: 'number', inputmode: 'numeric',
      min: settings.floor, max: settings.ceiling, step: 1, required: true, class: 'usa-input input',
      value: settings.minimumLength, 'aria-describedby': 'password-minimum-length-hint',
    });
    const save = h('button', { type: 'submit', class: 'usa-button button' }, 'Save');
    const form = h('form', { class: 'staff-form' },
      h('div', { class: 'field' },
        h('label', { for: 'password-minimum-length', class: 'usa-label' }, 'Minimum password length'),
        input,
        h('span', { class: 'usa-hint hint', id: 'password-minimum-length-hint' },
          `For new passwords. ${settings.floor} to ${settings.ceiling} characters.`)),
      h('div', { class: 'staff-actions' }, save));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      save.disabled = true;
      try {
        const updated = await api(PATH, { method: 'PUT', body: { minimumLength: Number(input.value) } });
        status.textContent = `Saved. The minimum is now ${updated.minimumLength} characters. Existing passwords keep working.`;
        input.value = updated.minimumLength;
      } catch (error) {
        status.textContent = `Not saved. ${error.message}`;
      } finally {
        save.disabled = false;
        status.focus();
      }
    });
    content.replaceChildren(form);
  }
}
