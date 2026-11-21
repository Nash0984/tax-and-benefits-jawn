import { h, api } from './shared.js';
import { referenceLabel } from './program-reference-coverage.js';

const endpoint = '/api/program-reference-suggestions';
const field = (label, control) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control);

export function mountReferenceSuggestionQueue(queue, path = endpoint, title = 'Corrections awaiting agency review') {
  const loadQueue = async () => {
    if (!queue) return;
    queue.hidden = false;
    const heading = () => h('h3', {}, title);
    queue.replaceChildren(heading(), h('p', { role: 'status' }, 'Loading suggestions…'));
    try {
      const { suggestions } = await api(path);
      queue.replaceChildren(heading(),
        h('p', {}, 'Marking a suggestion reviewed records that you read it. It does not update a rule.'),
        suggestions.length ? h('ul', { class: 'pp-inspect-list' }, suggestions.map((item) => {
          const status = h('p', { 'aria-live': 'polite' });
          const acknowledge = h('button', { type: 'button', class: 'button button-secondary', onclick: async () => {
            acknowledge.disabled = true;
            try {
              await api(`${path}/${encodeURIComponent(item.id)}/review`, { method: 'POST', body: {} });
              await loadQueue();
              queue.querySelector('h3').focus();
            } catch (error) {
              status.textContent = error.message;
              acknowledge.disabled = false;
            }
          } }, 'Mark reviewed');
          return h('li', { class: 'pp-inspect-item' },
            h('strong', {}, item.referenceId), h('p', {}, item.suggestion),
            h('p', {}, `Source: ${item.sourceCitation}`), h('p', {}, `Submitted ${new Date(item.submittedAt).toLocaleString()}`),
            acknowledge, status);
        })) : h('p', { role: 'status' }, 'No suggestions awaiting review.'));
      queue.querySelector('h3').tabIndex = -1;
    } catch (error) {
      queue.replaceChildren(heading(), h('p', { role: 'alert' }, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadQueue }, 'Retry loading suggestions'));
    }
  };
  loadQueue();
  return loadQueue;
}

export function mountProgramReferenceSuggestions(section, target, queue) {
  section.hidden = false;
  const loadQueue = mountReferenceSuggestionQueue(queue);
  const load = async () => {
    target.replaceChildren(h('p', { role: 'status' }, 'Loading reviewed references…'));
    try {
      const { references } = await api('/api/program-references');
      if (!references.length) {
        target.replaceChildren(h('p', { role: 'status' }, 'There are no reviewed reference tables in this agency’s scope.'));
        return;
      }
      const reference = h('select', { id: 'suggest-reference', required: true, class: 'input input-wide' },
        h('option', { value: '' }, 'Choose a reviewed reference'),
        references.map((row) => h('option', { value: row.id }, `${referenceLabel(row)} · ${row.from} through ${row.through}`)));
      const source = h('input', { id: 'suggest-source', required: true, minlength: '5', maxlength: '500', class: 'input input-wide' });
      const correction = h('textarea', { id: 'suggest-correction', required: true, minlength: '10', maxlength: '1500', class: 'input input-wide' });
      const shared = h('input', { type: 'checkbox', id: 'suggest-shared' });
      const sharedOption = h('label', { for: shared.id, class: 'check', hidden: true }, shared,
        h('span', {}, 'Send to platform policy reviewers instead of my agency. Include policy details only.'));
      reference.addEventListener('change', () => {
        shared.checked = false;
        sharedOption.hidden = references.find(({ id }) => id === reference.value)?.shared !== true;
      });
      const submit = h('button', { type: 'submit', class: 'button button-secondary' }, 'Send correction suggestion');
      const status = h('p', { 'aria-live': 'polite' });
      const form = h('form', { class: 'pp-form', onsubmit: async (event) => {
        event.preventDefault();
        const row = references.find(({ id }) => id === reference.value);
        if (!row) return;
        submit.disabled = true;
        const destination = shared.checked ? 'platform' : 'agency';
        status.textContent = 'Sending suggestion…';
        try {
          await api(endpoint, { method: 'POST', body: {
            referenceId: row.id, contentHash: row.contentHash, sourceCitation: source.value, suggestion: correction.value, destination,
          } });
          form.reset();
          sharedOption.hidden = true;
          status.textContent = destination === 'platform' ? 'Suggestion sent to platform policy reviewers. No rule changed.'
            : 'Suggestion sent to your agency’s review queue. No rule changed.';
          if (destination === 'agency') loadQueue();
        } catch (error) {
          status.textContent = error.message;
        } finally {
          submit.disabled = false;
        }
      } }, field('Reviewed reference', reference), field('Policy source or citation', source),
      field('What should be corrected?', correction), sharedOption, submit, status);
      target.replaceChildren(form);
    } catch (error) {
      target.replaceChildren(h('p', { role: 'alert' }, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Retry loading reviewed references'));
    }
  };
  load();
}
