import { api, h } from './shared.js';

const endpoint = '/api/admin/program-reference-coverage';
const dates = ({ from, through }) => `${from} through ${through}`;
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
export const referenceLabel = ({ program, key, layer, jurisdiction, basis, figuresYear, untilReplaced }) =>
  `${program} · ${jurisdiction} · ${key} (${layer}, ${basis})${figuresYear ? ` · ${figuresYear} figures` : ''}`
  + (untilReplaced ? ' · used until a newer version is added' : '');

export function mountProgramReferenceCoverage(section, target) {
  section.hidden = false;
  const load = async () => {
    target.replaceChildren(h('p', { role: 'status' }, 'Loading published program references…'));
    try {
      const { references } = await api('/api/program-references');
      if (!references.length) {
        target.replaceChildren(h('p', { role: 'status' }, 'There are no published reference tables for this agency’s scope.'));
        return;
      }
      const select = h('select', { id: 'coverage-reference', required: true, class: 'input input-wide' },
        h('option', { value: '' }, 'Choose a published reference'),
        references.map((row) => h('option', { value: row.id },
          `${referenceLabel(row)} · ${dates(row)} · ${currentnessLabel(row.currentness?.status)}`)));
      const from = h('input', { type: 'date', id: 'coverage-from', required: true, class: 'input input-wide' });
      const through = h('input', { type: 'date', id: 'coverage-through', required: true, class: 'input input-wide' });
      const citation = h('p', { class: 'pp-muted' });
      const result = h('div', { 'aria-live': 'polite' });
      const check = h('button', { type: 'submit', class: 'button button-secondary' }, 'Check proposed dates');
      check.disabled = true;
      const field = (label, control) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
      let version = 0;
      const invalidate = () => { version += 1; result.replaceChildren(); check.disabled = !select.value; };
      select.addEventListener('change', () => {
        const row = references.find(({ id }) => id === select.value);
        from.value = row?.from ?? '';
        through.value = row?.through ?? '';
        citation.textContent = row
          ? `Current review window: ${dates(row)}. Source: ${row.authority.citation}. Currentness: ${currentnessLabel(row.currentness?.status)}. `
            + (row.currentness?.verifiedAt ? `Source review recorded ${row.currentness.verifiedAt}.`
              : 'Source-review date is not recorded.')
          : '';
        invalidate();
      });
      from.addEventListener('input', invalidate);
      through.addEventListener('input', invalidate);
      target.replaceChildren(h('form', { class: 'pp-form', onsubmit: async (event) => {
        event.preventDefault();
        const row = references.find(({ id }) => id === select.value);
        if (!row) return;
        if (from.value > through.value) {
          result.replaceChildren(h('p', { role: 'alert' }, 'Proposed through date must be on or after the proposed start date.'));
          through.focus();
          return;
        }
        const request = ++version;
        check.disabled = true;
        result.replaceChildren(h('p', {}, 'Checking the proposed dates…'));
        try {
          const report = await api(`${endpoint}/preview`, { method: 'POST', body: {
            referenceId: row.id, contentHash: row.contentHash, from: from.value, through: through.value,
          } });
          if (request !== version) return;
          result.replaceChildren(h('p', {}, report.ok ? 'No new gaps or overlaps in this preview.' : 'Review these date changes before release.'),
            report.findings.length ? h('ul', {}, report.findings.map((finding) => h('li', {},
              `${finding.kind === 'gap' ? 'No reviewed table' : 'More than one reviewed table'}: ${dates(finding)}. `,
              finding.kind === 'overlap' ? `Conflicting versions: ${finding.proposedReferenceIds.join(', ')}.` : ''))) : null,
            h('p', { class: 'pp-muted' }, 'Nothing was saved or published.'));
        } catch (error) {
          if (request === version) result.replaceChildren(h('p', { role: 'alert' }, error.message));
        } finally {
          if (request === version) check.disabled = false;
        }
      } }, field('Published reference', select), citation,
      h('div', { class: 'pp-field-grid' }, field('Proposed from', from), field('Proposed through (inclusive)', through)),
      check), result);
    } catch (error) {
      target.replaceChildren(h('p', { role: 'alert' }, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Retry loading published references'));
    }
  };
  load();
}
