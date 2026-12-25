import { api, h } from './shared.js';
import { referenceLabel } from './program-reference-coverage.js';

const field = (label, control) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
const valuesFor = {
  'state-plan-income-authority': ['Federal poverty guideline percent', 'State median income percent', 'Federal poverty floor percent'],
  'federal-poverty-percent': ['Federal poverty guideline percent'],
  'tax-year-magi-cents': ['Other filing statuses (dollars)', 'Married filing jointly (dollars)'],
  'tax-year-state-tax-forgiveness': ['Pennsylvania tax forgiveness approval value'],
  'tax-year-local-wage-tax-withholding-cents': ['Withholding floor (dollars)'],
  'verified-program-participation': ['Verified benefit participation value'],
  'cumulative-months': ['Month limit'],
  'monthly-countable-cents': ['Income Eligibility Standard (dollars)'],
};
const valueLabel = (basis, index, length) => valuesFor[basis]?.[index]
  ?? (basis === 'annual-household-cents' && index === length - 1
    ? 'Each additional person (dollars)'
    : `Household of ${index + 1} (dollars)`);
const button = (label, options = {}) => h('button', { type: 'button', class: 'button button-secondary', ...options }, label);
const currentnessLabel = (status) => ({
  current: 'effective and reviewed',
  not_reviewed: 'in effect, not yet reviewed',
  review_due: 'review deadline reached',
  unresolved: 'source review unresolved',
  conflicting: 'conflicting versions',
  withdrawn: 'withdrawn',
  expired: 'expired',
  future: 'not effective yet',
}[status] ?? 'unresolved');

export function mountReferencePublication(target, endpoint) {
  async function load() {
    target.replaceChildren(h('p', { role: 'status' }, 'Loading publishable reference tables…'));
    try {
      const { references } = await api(endpoint);
      if (!references.length) {
        target.replaceChildren(h('p', {}, 'No published reference tables are available in this scope.'));
        return;
      }
      const select = h('select', { id: 'publish-reference', class: 'input input-wide', required: true },
        h('option', { value: '' }, 'Choose a reference table'),
        references.map((row) => h('option', { value: row.id },
          `${referenceLabel(row)} · ${row.from} through ${row.through} · ${currentnessLabel(row.currentness?.status)}`)));
      const editors = h('div');
      const results = h('div', { 'aria-live': 'polite' });
      const status = h('p', { role: 'status' });
      select.addEventListener('change', () => {
        results.replaceChildren();
        status.textContent = '';
        const row = references.find(({ id }) => id === select.value);
        editors.replaceChildren();
        if (!row) return;
        const mode = h('select', { id: 'publish-mode', class: 'input input-wide', required: true },
          h('option', { value: 'replace' }, 'Replace this period'),
          h('option', { value: 'add' }, 'Add a new period without replacing this one'));
        const input = (name, type, value, attrs = {}) => h('input', {
          id: `publish-${name}`, class: 'input input-wide', type, value, required: true, ...attrs,
        });
        const start = input('from', 'date', row.from);
        const end = input('through', 'date', row.through);
        const authority = input('authority', 'text', row.authority.authority, { maxlength: 200 });
        const citation = input('citation', 'text', row.authority.citation, { maxlength: 500 });
        const url = input('url', 'url', row.authority.url, { maxlength: 2000 });
        const reason = h('textarea', { id: 'publish-reason', class: 'input input-wide', required: true, minlength: 10, maxlength: 1500 });
        const currency = row.basis.endsWith('-cents');
        const values = row.values.map((value, index) => input(`value-${index}`, 'number', currency ? (value / 100).toFixed(2) : value,
          { min: 0, step: currency ? '0.01' : '1', inputmode: currency ? 'decimal' : 'numeric' }));
        const preview = button('Preview exact change', { type: 'submit' });
        let revision = 0;
        const form = h('form', { class: 'pp-form', oninput: () => { revision += 1; preview.disabled = false; results.replaceChildren(); },
          onsubmit: async (event) => {
            event.preventDefault();
            const version = ++revision;
            const payload = { referenceId: row.id, contentHash: row.contentHash, mode: mode.value,
              from: start.value, through: end.value,
              values: values.map((control) => currency ? Math.round(control.valueAsNumber * 100) : control.valueAsNumber),
              authority: authority.value, citation: citation.value, url: url.value, reason: reason.value };
            preview.disabled = true;
            results.replaceChildren(h('p', {}, 'Checking date coverage…'));
            try {
              const { previewHash, findings } = await api(`${endpoint}/preview`, { method: 'POST', body: payload });
              if (revision !== version || !form.isConnected) return;
              const hasOverlap = findings.some(({ kind }) => kind === 'overlap');
              const hasGap = findings.some(({ kind }) => kind === 'gap');
              results.replaceChildren(h('h3', {}, 'Review before publishing'),
                h('p', {}, `${referenceLabel(row)}: proposed ${payload.from} through ${payload.through}.`),
                h('p', {}, `Source: ${payload.authority} · ${payload.citation}. Reason: ${payload.reason}`),
                findings.length ? h('ul', {}, findings.map(({ kind, from, through }) => h('li', {},
                  `${kind === 'gap' ? 'Uncovered dates' : 'Conflicting dates'}: ${from} through ${through}`)))
                  : h('p', {}, 'No new gaps or overlaps.'),
                hasOverlap ? h('p', {}, 'Publication is blocked until you fix the overlapping dates.') : null);
              if (hasOverlap) return;
              results.append(h('p', { class: 'pp-muted' },
                'Publishing records the authorized publisher and publication date as source-review evidence.'));
              const confirmGap = h('input', { type: 'checkbox', required: hasGap, id: 'publish-confirm-gaps' });
              const confirmSource = h('input', { type: 'checkbox', required: true, id: 'publish-confirm-source' });
              const publish = button('Publish reviewed version', { type: 'submit' });
              results.append(h('form', { class: 'pp-form', onsubmit: async (submitEvent) => {
                submitEvent.preventDefault();
                publish.disabled = true;
                select.disabled = true;
                for (const control of form.elements) control.disabled = true;
                status.textContent = 'Publishing the reviewed version…';
                try {
                  await api(`${endpoint}/publish`, {
                    method: 'POST', body: { ...payload, previewHash, confirmGaps: hasGap && confirmGap.checked,
                      confirmSource: confirmSource.checked },
                  });
                  await load();
                  target.prepend(h('p', { role: 'status' }, 'Reviewed version published. Historical case evidence was not changed.'));
                } catch (error) {
                  status.textContent = error.message;
                  publish.disabled = false;
                  select.disabled = false;
                  for (const control of form.elements) control.disabled = false;
                }
              } }, hasGap ? h('label', { for: confirmGap.id, class: 'check' }, confirmGap,
                h('span', {}, 'I confirm these exact dates are deliberately unsupported for the reason entered above.')) : null,
              h('label', { for: confirmSource.id, class: 'check' }, confirmSource,
                h('span', {}, 'I reviewed the authority, values and dates and intend to publish this version for the stated scope.')),
              publish));
            } catch (error) {
              if (revision === version) results.replaceChildren(h('p', { role: 'alert' }, error.message));
            } finally {
              if (revision === version) preview.disabled = false;
            }
          },
        }, field('Change type', mode),
        h('div', { class: 'pp-field-grid' }, field('Effective from', start), field('Effective through (inclusive)', end)),
        h('div', { class: 'pp-field-grid' }, values.map((control, index) => field(valueLabel(row.basis, index, values.length), control))),
        field('Publishing authority', authority), field('Primary-source citation', citation), field('HTTPS source address', url),
        field('Reason for this change, including any intended date limits', reason), preview);
        editors.append(form);
      });
      target.replaceChildren(field('Reference table', select), editors, results, status);
    } catch (error) {
      target.replaceChildren(h('p', { role: 'alert' }, error.message), button('Retry loading tables', { onclick: load }));
    }
  }
  load();
}
