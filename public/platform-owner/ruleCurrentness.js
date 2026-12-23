import { api, h } from '/shared.js';
import { labelledField, text } from './ui.js';

const STATUS_LABELS = {
  current: 'Effective and reviewed',
  review_due: 'Review deadline reached',
  withdrawn: 'Withdrawn',
  conflicting: 'Conflicting versions',
  unresolved: 'Unresolved evidence or dates',
  expired: 'Effective period ended',
  future: 'Not effective yet',
  retired: 'Retired release',
  draft: 'Draft',
  all: 'All statuses',
};

function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function metadata(label, value) {
  return h('div', {}, h('dt', {}, label), h('dd', {}, value));
}

function formatPeriod(period) {
  if (!period || !period.from) return 'Effective start date not recorded';
  return `${period.from} to ${period.to || 'no end date recorded'}`;
}

function sourceDetails(source, index) {
  const url = safeHttpsUrl(source.url);
  const citation = h('strong', {}, text(source.citation, 'Citation not recorded'));
  const sourceUrl = url
    ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open cited source')
    : h('span', {}, 'No safe HTTPS source link');
  return h('li', { class: 'owner-currentness-source' },
    h('div', {}, citation,
      h('span', { class: 'owner-currentness-source-role' }, ` · ${text(source.role, 'role not recorded')}`)),
    source.locator ? h('p', {}, `Location: ${text(source.locator)}`) : null,
    sourceUrl,
    source.quote ? h('details', { class: 'owner-currentness-quote' },
      h('summary', {}, `View source quotation ${index + 1}`),
      h('blockquote', {}, source.quote)) : null);
}

function ruleVersion(row) {
  const state = STATUS_LABELS[row.status] || 'Unresolved';
  const review = row.reviewStatus === 'reviewed'
    ? `Reviewed ${row.evidence.verifiedAt} by ${text(row.evidence.verifiedBy)}`
    : row.reviewStatus === 'review_due'
      ? `Review due ${row.evidence.reviewDueOn}`
      : 'Source-review evidence is missing or invalid';
  const content = row.value !== null ? row.value : row.logic;
  const ruleContent = content === null || content === undefined
    ? 'No separate value or expression is recorded.'
    : JSON.stringify(content, null, 2);
  return h('details', { class: 'owner-currentness-record' },
    h('summary', { class: 'owner-currentness-summary' },
      h('span', { class: 'owner-currentness-title' }, `${text(row.title, row.id)} · ${row.id}`),
      h('span', { class: `owner-currentness-badge is-${row.status}` }, state)),
    h('div', { class: 'owner-currentness-body' },
      h('dl', { class: 'owner-currentness-meta' },
        metadata('Program', text(row.program)),
        metadata('Jurisdiction', text(row.jurisdiction)),
        metadata('Effective period', formatPeriod(row.effective)),
        metadata('Effective-date status', STATUS_LABELS[row.effectiveStatus] || text(row.effectiveStatus)),
        metadata('Source review', review),
        metadata('Review deadline', row.evidence.reviewDueOn || 'No review deadline recorded'),
        metadata('Overlapping version conflict', row.conflicting ? 'Yes — review required' : 'No conflict found'),
        metadata('Evidence tier', row.evidence.tier === null ? 'Not recorded' : String(row.evidence.tier)),
        metadata('Rule agency label', text(row.agency, 'Not recorded')),
        metadata('Rule source file', h('code', {}, text(row.source?.path, 'Not recorded'))),
        metadata('Rule release revision', h('code', {}, text(row.source?.revision, 'Not recorded')))),
      h('p', { class: 'owner-currentness-policy-content' },
        h('strong', {}, 'Recorded value or logic'),
        h('pre', {}, ruleContent)),
      h('h4', {}, 'Controlling source evidence'),
      row.controllingSources.length
        ? h('ul', { class: 'owner-currentness-sources' }, ...row.controllingSources.map(sourceDetails))
        : h('p', {}, 'No controlling source citation is recorded.'),
      h('p', { class: 'owner-currentness-caveat' },
        '“Effective and reviewed” means the recorded effective period covers the selected date and the release contains reviewer/date evidence. It does not prove the source remains legally controlling.')));
}

export function ruleCurrentnessSection() {
  const filters = { search: '', program: '', jurisdiction: '', status: 'unresolved', asOf: '' };
  let offset = 0;
  const limit = 40;
  const search = h('input', { class: 'input input-wide', id: 'rule-currentness-search', type: 'search', maxlength: '200' });
  const program = h('input', { class: 'input input-wide', id: 'rule-currentness-program', type: 'text', maxlength: '80' });
  const jurisdiction = h('input', { class: 'input input-wide', id: 'rule-currentness-jurisdiction', type: 'text', maxlength: '80' });
  const asOf = h('input', { class: 'input input-wide', id: 'rule-currentness-date', type: 'date' });
  const statusSelect = h('select', { class: 'input input-wide', id: 'rule-currentness-status' },
    ...Object.entries(STATUS_LABELS).map(([value, label]) => h('option', {
      value,
      selected: value === filters.status,
    }, label)));
  const count = h('p', { class: 'owner-currentness-count', role: 'status', 'aria-live': 'polite' });
  const totals = h('ul', { class: 'owner-currentness-totals', 'aria-label': 'Rule version status totals' });
  const content = h('div', { class: 'owner-currentness-results', 'aria-live': 'polite', 'aria-busy': 'true' });
  const previous = h('button', { type: 'button', class: 'button button-secondary' }, 'Previous');
  const next = h('button', { type: 'button', class: 'button button-secondary' }, 'Next');

  async function load() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading rule currentness…'));
    try {
      const params = new URLSearchParams();
      Object.entries({ ...filters, offset, limit }).forEach(([key, value]) => {
        if (value !== '' && value !== undefined) params.set(key, String(value));
      });
      const result = await api(`/api/platform/rule-currentness?${params}`);
      const records = Array.isArray(result.records) ? result.records : [];
      const start = result.total ? result.offset + 1 : 0;
      const end = Math.min(result.total, result.offset + result.limit);
      count.textContent = `${start}–${end} of ${result.total} versions · reviewed against ${result.asOf}`;
      totals.replaceChildren(...Object.entries(result.counts ?? {})
        .filter(([, value]) => value > 0)
        .map(([key, value]) => h('li', {}, `${STATUS_LABELS[key] || key}: ${value}`)));
      previous.disabled = result.offset <= 0;
      next.disabled = result.offset + result.limit >= result.total;
      content.replaceChildren(records.length
        ? h('div', { class: 'owner-currentness-list' }, ...records.map(ruleVersion))
        : h('div', { class: 'owner-currentness-empty' },
          h('strong', {}, 'No rule versions match these filters'),
          h('span', {}, 'Try another program, jurisdiction, date, or status.')));
    } catch (error) {
      content.replaceChildren(
        h('div', { class: 'owner-history-error' },
          h('strong', {}, 'Rule currentness could not be loaded'),
          h('p', {}, error.message || 'Retry to load the installed rule evidence.'),
          h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Retry currentness')));
      count.textContent = 'Rule currentness unavailable';
      totals.replaceChildren();
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  const form = h('form', { class: 'owner-currentness-filter-form', onsubmit: (event) => {
    event.preventDefault();
    filters.search = search.value.trim();
    filters.program = program.value.trim();
    filters.jurisdiction = jurisdiction.value.trim();
    filters.status = statusSelect.value;
    filters.asOf = asOf.value;
    offset = 0;
    load();
  } },
    labelledField('Search rule, title, or citation', search, null, search.id),
    labelledField('Program code', program, 'Optional; use the code present in the rule release.', program.id),
    labelledField('Jurisdiction code', jurisdiction, 'Optional; use the code present in the rule release.', jurisdiction.id),
    labelledField('Date to assess', asOf, 'Leave blank to use the platform date.', asOf.id),
    labelledField('Currentness status', statusSelect, null, statusSelect.id),
    h('div', { class: 'owner-form-actions' }, h('button', { type: 'submit', class: 'button' }, 'Apply filters')));
  previous.addEventListener('click', () => { offset = Math.max(0, offset - limit); load(); });
  next.addEventListener('click', () => { offset += limit; load(); });

  const section = h('section', { class: 'owner-card owner-currentness', 'aria-labelledby': 'owner-currentness-title' },
    h('div', { class: 'owner-section-heading owner-currentness-heading' },
      h('div', {},
        h('span', { class: 'owner-kicker' }, 'INSTALLED RULE RELEASE'),
        h('h2', { id: 'owner-currentness-title' }, 'Rule currentness'),
        h('p', { class: 'owner-section-copy' },
          'Review program and jurisdiction scope, effective dates, controlling citations, and recorded source-review evidence for each installed version.')),
      h('span', { class: 'owner-count' }, 'READ ONLY')),
    h('div', { class: 'owner-rule-note owner-currentness-note' },
      h('strong', {}, 'No shared review interval is assumed'),
      h('span', {}, 'A rule is marked current only when its effective period covers the selected date and its release includes valid reviewer/date evidence. A deadline is due only when the rule records one. Missing evidence remains unresolved; an owner review does not itself change or publish a rule.')),
    h('p', { class: 'owner-section-copy owner-currentness-publish-link' },
      h('a', { href: '/platform-reference-publication.html' }, 'Publish shared reviewed reference tables'),
      ' · This separate publication workflow does not change the installed rule release shown here.'),
    form,
    totals,
    count,
    content,
    h('div', { class: 'owner-currentness-pagination' }, previous, next));
  load();
  return section;
}
