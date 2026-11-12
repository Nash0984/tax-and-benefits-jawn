import { api, h } from '/shared.js';
import { dateTime, labelledField, text } from './ui.js';

const AUTHORITY_PACKAGE_LEVEL_LABELS = {
  federal_baseline: 'Federal program baseline',
  federal_state_varies: 'Federal authority, state variation',
  jurisdiction_overlay: 'Jurisdiction option overlay',
  jurisdiction_specific: 'Jurisdiction-specific rule',
  unmapped: 'Needs package mapping',
};

function authorityRecord(record) {
  const details = h('details', { class: 'owner-source-details owner-authority-record' });
  const placement = record.packagePlacement || {};
  const packagePaths = Array.isArray(placement.packages)
    ? placement.packages.map((entry) => entry.id).join(' · ')
    : '';
  details.append(h('summary', { class: 'owner-source-summary' },
    h('span', { class: 'owner-source-title' }, text(record.citation, 'Citation not provided')),
    h('span', { class: 'owner-source-badges' },
      h('span', { class: 'owner-source-badge' }, text(record.program)),
      h('span', { class: 'owner-source-badge owner-source-badge-muted' }, text(record.jurisdiction)),
      h('span', { class: 'owner-source-badge owner-source-badge-muted' }, text(record.verificationGrade)))));

  const fields = [
    ['Topic', record.topic],
    ['Recorded status', record.status],
    ['Original verification note', record.verificationTier],
    ['Baseline relationship', record.baselineRelationship],
    ['Candidate package layer', AUTHORITY_PACKAGE_LEVEL_LABELS[placement.level] || 'Needs package mapping'],
    ['Candidate program packages', packagePaths || 'Not assigned'],
    ['Candidate federal parent packages', Array.isArray(placement.inheritsFrom) && placement.inheritsFrom.length
      ? placement.inheritsFrom.join(' · ')
      : 'No parent inferred'],
    ['Package mapping state', placement.mappingStatus || 'needs_mapping'],
    ['Package map version', placement.version || 'Unavailable'],
    ['URL verification note', record.urlVerificationNote],
    ['Source file row', String(record.sourceRow)],
    ['Source file modified', dateTime(record.sourceModifiedAt)],
    ['Source SHA-256', record.sourceSha256],
    ['Record SHA-256', record.sourceRecordHash],
  ];
  const primarySource = record.safePrimarySourceUrl
    ? h('a', {
      href: record.safePrimarySourceUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
    }, record.safePrimarySourceUrl)
    : h('span', {}, text(record.primarySourceUrl, 'No source URL recorded'),
      record.primarySourceUrl ? ' · not linked because it is not a safe HTTPS URL' : '');
  details.append(h('div', { class: 'owner-source-body' },
    h('dl', { class: 'owner-source-meta' }, ...fields.map(([label, value]) => h('div', {},
      h('dt', {}, label),
      h('dd', {}, text(value))))),
    h('p', { class: 'owner-authority-package-note' },
      text(placement.note, 'Candidate package placement only; no rules are activated.'),
      ' Every package link remains non-executable and leaves the original source row unchanged.'),
    h('div', { class: 'owner-authority-notes' },
      h('h4', {}, 'Existing evidence and notes'),
      h('p', {}, text(record.notes, 'No notes in this row.')),
      h('h4', {}, 'Primary source URL'),
      h('p', { class: 'owner-authority-url' }, primarySource)),
    h('p', { class: 'owner-authority-lineage' }, `Imported from ${record.sourceFileName}, row ${record.sourceRow}. Original source fields and verification status are preserved.`)));
  return details;
}

export function authorityRegistrySection() {
  let filters = { search: '', program: '', jurisdiction: '', verificationTier: '', packageLevel: '' };
  let offset = 0;
  const limit = 20;
  const content = h('div', { class: 'owner-source-results', 'aria-live': 'polite', 'aria-busy': 'true' });
  const search = h('input', {
    class: 'input input-wide',
    id: 'authority-search',
    type: 'search',
    maxlength: '200',
    placeholder: 'Search citations, topics, and evidence notes',
  });
  const program = h('select', { class: 'input input-wide', id: 'authority-program' }, h('option', { value: '' }, 'All programs'));
  const jurisdiction = h('select', { class: 'input input-wide', id: 'authority-jurisdiction' }, h('option', { value: '' }, 'All jurisdictions'));
  const verificationTier = h('select', { class: 'input input-wide', id: 'authority-tier' },
    h('option', { value: '' }, 'All verification tiers'));
  const packageLevel = h('select', { class: 'input input-wide', id: 'authority-package-layer' },
    h('option', { value: '' }, 'All package layers'));
  const status = h('p', { class: 'owner-source-count', role: 'status', 'aria-live': 'polite' });
  const sourceMetadata = h('p', { class: 'owner-authority-source', role: 'status' }, 'Loading source snapshot details…');
  const previous = h('button', { type: 'button', class: 'button button-secondary' }, 'Previous');
  const next = h('button', { type: 'button', class: 'button button-secondary' }, 'Next');
  const pagination = h('div', { class: 'owner-source-pagination' }, previous, next);

  async function loadRecords() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading authority records…'));
    try {
      const params = new URLSearchParams();
      Object.entries({ ...filters, limit, offset }).forEach(([key, value]) => {
        if (value !== '' && value !== undefined) params.set(key, String(value));
      });
      const result = await api(`/api/platform/authority-records?${params.toString()}`);
      const records = Array.isArray(result?.records) ? result.records : [];
      const source = result?.source || {};
      const sourceNodes = [
        h('span', {}, `Source file: ${text(source.fileName)} · modified ${dateTime(source.modifiedAt)} · SHA-256 `),
        h('code', {}, text(source.sha256)),
      ];
      if (source.url) sourceNodes.push(h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open original Drive file'));
      sourceMetadata.replaceChildren(...sourceNodes);
      const setOptions = (select, values, label, currentValue) => {
        select.replaceChildren(h('option', { value: '' }, label),
          ...values.map((value) => h('option', { value, selected: value === currentValue }, value)));
      };
      setOptions(program, result.programs || [], 'All programs', filters.program);
      setOptions(jurisdiction, result.jurisdictions || [], 'All jurisdictions', filters.jurisdiction);
      setOptions(verificationTier, result.verificationGrades || [], 'All verification tiers', filters.verificationTier);
      packageLevel.replaceChildren(
        h('option', { value: '' }, 'All package layers'),
        ...(result.packageLevels || []).map((value) => h('option', {
          value,
          selected: value === filters.packageLevel,
        }, AUTHORITY_PACKAGE_LEVEL_LABELS[value] || value)),
      );
      const from = result.total ? result.offset + 1 : 0;
      const to = Math.min(result.total, result.offset + result.limit);
      const counts = result.verificationCounts || {};
      status.textContent = `${from}–${to} of ${result.total} matching authority rows · ${result.totalRecords} imported · A ${counts['TIER-A'] || 0} · B ${counts['TIER-B'] || 0} · C ${counts['TIER-C'] || 0} · D ${counts['TIER-D'] || 0}`;
      previous.disabled = result.offset <= 0;
      next.disabled = result.offset + result.limit >= result.total;
      content.replaceChildren(records.length
        ? h('div', { class: 'owner-source-list' }, ...records.map(authorityRecord))
        : h('div', { class: 'owner-source-empty' },
          h('strong', {}, 'No matching authority rows'),
          h('span', {}, 'Change the filters or search terms to see other imported records.')));
    } catch (error) {
      content.replaceChildren(h('div', { class: 'owner-history-error' },
        h('strong', {}, 'Authority register could not be loaded'),
        h('p', {}, error.message || 'Retry to load the imported source records.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadRecords }, 'Retry register')));
      status.textContent = 'Authority register unavailable';
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  const filterForm = h('form', { class: 'owner-source-filter-form', onsubmit: (event) => {
    event.preventDefault();
    filters = {
      search: search.value.trim(),
      program: program.value,
      jurisdiction: jurisdiction.value,
      verificationTier: verificationTier.value,
      packageLevel: packageLevel.value,
    };
    offset = 0;
    loadRecords();
  } },
    labelledField('Search', search, null, search.id),
    labelledField('Program', program, null, program.id),
    labelledField('Jurisdiction', jurisdiction, null, jurisdiction.id),
    labelledField('Recorded evidence tier', verificationTier, null, verificationTier.id),
    labelledField('Candidate package layer', packageLevel, 'Proposed organization only; no rules are activated.', packageLevel.id),
    h('div', { class: 'owner-form-actions' }, h('button', { type: 'submit', class: 'button' }, 'Apply filters')));
  previous.addEventListener('click', () => { offset = Math.max(0, offset - limit); loadRecords(); });
  next.addEventListener('click', () => { offset += limit; loadRecords(); });

  const section = h('section', { class: 'owner-card owner-source-registry', 'aria-labelledby': 'owner-authority-title' },
    h('div', { class: 'owner-section-heading owner-source-heading' },
      h('div', {}, h('span', { class: 'owner-kicker' }, 'IMPORTED LEGAL AUTHORITY EVIDENCE'),
        h('h2', { id: 'owner-authority-title' }, 'Existing SNAP and Medicaid authority register'),
        h('p', { class: 'owner-section-copy' }, 'The original authority rows, verification tiers, citations, and notes are preserved for rules-as-code work. Filter by program, jurisdiction, tier, or search the recorded evidence.')),
      h('span', { class: 'owner-count' }, 'OWNER ONLY')),
    h('div', { class: 'owner-rule-note owner-source-warning' },
      h('strong', {}, 'All rows retained · no rules rejected or activated'),
      h('span', {}, 'This is the existing source register, not a current-law guarantee or executable policy. Previous verification notes are carried forward as recorded; disputed, incomplete, and non-HTTPS source entries remain visible. Rule rejection requires your approval through the chat popup.')),
    sourceMetadata,
    filterForm,
    status,
    content,
    pagination);
  loadRecords();
  return section;
}
