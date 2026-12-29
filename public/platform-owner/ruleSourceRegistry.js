import { api, h } from '/shared.js';
import { dateTime, labelledField, notice, text } from './ui.js';

const SOURCE_REVIEW_LABELS = {
  unreviewed: 'Not reviewed',
  primary_source_checked: 'Primary source checked',
  candidate_only: 'Candidate only',
  do_not_use: 'Do not use',
};
const SOURCE_TRANSFER_LABELS = {
  not_started: 'Not started',
  selected: 'Selected for transfer',
  ported: 'Ported',
  deferred: 'Deferred',
};

async function loadRuleSourceHistory(container, button, sourceId) {
  button.disabled = true;
  container.setAttribute('aria-busy', 'true');
  container.replaceChildren(h('p', { role: 'status' }, 'Loading source audit history…'));
  try {
    const result = await api(`/api/platform/rule-sources/${sourceId}/history`);
    const events = Array.isArray(result?.events) ? result.events : [];
    container.replaceChildren(events.length
      ? h('ol', { class: 'owner-source-history' }, ...events.map((event) => h('li', {},
        h('time', { datetime: event.at }, dateTime(event.at)),
        h('span', {}, `${text(SOURCE_REVIEW_LABELS[event.previousReviewStatus], event.previousReviewStatus)} → ${text(SOURCE_REVIEW_LABELS[event.reviewStatus], event.reviewStatus)}`),
        h('span', {}, `${text(SOURCE_TRANSFER_LABELS[event.previousTransferStatus], event.previousTransferStatus)} → ${text(SOURCE_TRANSFER_LABELS[event.transferStatus], event.transferStatus)}`),
        h('p', {}, text(event.reason)))))
      : h('p', {}, 'No changes have been recorded for this source.'));
  } catch (error) {
    container.replaceChildren(notice(error.message || 'Source history could not be loaded.'));
  } finally {
    button.disabled = false;
    container.setAttribute('aria-busy', 'false');
  }
}

function sourceRecord(source, onSaved) {
  const details = h('details', { class: 'owner-source-details' });
  const summary = h('summary', { class: 'owner-source-summary' },
    h('span', { class: 'owner-source-title' }, text(source.title)),
    h('span', { class: 'owner-source-badges' },
      h('span', { class: 'owner-source-badge' }, text(SOURCE_REVIEW_LABELS[source.sourceReviewStatus], source.sourceReviewStatus)),
      h('span', { class: 'owner-source-badge owner-source-badge-muted' }, text(SOURCE_TRANSFER_LABELS[source.transferStatus], source.transferStatus))));
  const sourceLinks = source.paths.length
    ? h('ul', { class: 'owner-source-paths' }, ...source.paths.map((entry) => h('li', {},
      entry.url
        ? h('a', { href: entry.url, target: '_blank', rel: 'noopener noreferrer' }, entry.path)
        : h('code', {}, entry.path))))
    : h('p', { class: 'owner-source-copy' }, 'No matching code paths were found in this repository snapshot.');
  const sourceUrl = h('input', {
    class: 'input input-wide',
    id: `source-url-${source.id}`,
    name: 'primarySourceUrl',
    type: 'url',
    maxlength: '2048',
    value: source.primarySourceUrl,
    autocomplete: 'url',
  });
  const citation = h('textarea', {
    class: 'input input-wide owner-source-textarea',
    id: `source-citation-${source.id}`,
    name: 'citation',
    maxlength: '1200',
  });
  citation.value = source.citation;
  const reviewNote = h('textarea', {
    class: 'input input-wide owner-source-textarea',
    id: `source-note-${source.id}`,
    name: 'reviewNote',
    maxlength: '1000',
  });
  reviewNote.value = source.reviewNote;
  const transferReference = h('input', {
    class: 'input input-wide',
    id: `source-transfer-${source.id}`,
    name: 'transferReference',
    type: 'text',
    maxlength: '500',
    value: source.transferReference,
  });
  const reviewSelect = h('select', { class: 'input input-wide', id: `source-review-${source.id}`, name: 'sourceReviewStatus' },
    ...(source.sourceReviewStatus === 'do_not_use'
      ? [h('option', { value: 'do_not_use', selected: true, disabled: true }, 'Do not use — existing state; chat approval required')]
      : []),
    ...Object.entries(SOURCE_REVIEW_LABELS).filter(([value]) => value !== 'do_not_use').map(([value, label]) => h('option', {
      value,
      selected: value === source.sourceReviewStatus,
    }, label)));
  const transferSelect = h('select', { class: 'input input-wide', id: `source-transfer-status-${source.id}`, name: 'transferStatus' },
    ...Object.entries(SOURCE_TRANSFER_LABELS).map(([value, label]) => h('option', {
      value,
      selected: value === source.transferStatus,
    }, label)));
  const reason = h('textarea', {
    class: 'input input-wide owner-source-textarea',
    id: `source-reason-${source.id}`,
    name: 'reason',
    minlength: '10',
    maxlength: '500',
    required: true,
  });
  const status = h('div', { class: 'owner-form-status', role: 'status', 'aria-live': 'polite' });
  const save = h('button', { class: 'button', type: 'submit' }, 'Save audited review');
  const form = h('form', { class: 'owner-source-form', onsubmit: async (event) => {
    event.preventDefault();
    status.replaceChildren();
    if (reason.value.trim().length < 10) {
      status.append(notice('Give a short reason for the registry change.'));
      reason.focus();
      return;
    }
    save.disabled = true;
    save.textContent = 'Saving review…';
    try {
      await api(`/api/platform/rule-sources/${source.id}`, {
        method: 'POST',
        body: {
          sourceReviewStatus: reviewSelect.value,
          transferStatus: transferSelect.value,
          primarySourceUrl: sourceUrl.value,
          citation: citation.value,
          reviewNote: reviewNote.value,
          transferReference: transferReference.value,
          reason: reason.value,
        },
      });
      status.append(notice('The source record was saved to the platform audit trail.', 'success'));
      reason.value = '';
      await onSaved();
    } catch (error) {
      status.append(notice(error.message || 'The source record could not be saved.'));
    } finally {
      save.disabled = false;
      save.textContent = 'Save audited review';
    }
  } },
    h('div', { class: 'owner-source-fields' },
      labelledField('Source review', reviewSelect, 'A checked citation is not a legal approval or active rule. Rejection requires owner approval through the chat popup.', reviewSelect.id),
      labelledField(source.sourceKind === 'google_drive' ? 'Artifact integration status' : 'Code transfer status', transferSelect,
        source.sourceKind === 'google_drive'
          ? 'Use “Ported” only after content or a structured record is integrated into this application.'
          : 'Use “Ported” only after code exists in this application.',
        transferSelect.id),
      labelledField('Official primary-source URL', sourceUrl,
        'Use the government or other controlling source, not an internal Drive copy. HTTPS only; this registry does not fetch it.',
        sourceUrl.id),
      labelledField('Specific citation', citation, 'Identify the document, section, page, or authoritative source detail.', citation.id),
      labelledField('Review note', reviewNote, 'Record limits, mismatches, uncertainty, or why a source is not authoritative.', reviewNote.id),
      labelledField('Transfer evidence', transferReference, 'Required when marking code as ported; use a destination path or link.', transferReference.id),
      labelledField('Reason for this update', reason, 'Do not enter applicant, household, medical, or case data.', reason.id)),
    h('div', { class: 'owner-form-actions' }, save),
    status);
  const auditContainer = h('div', { class: 'owner-source-audit', 'aria-live': 'polite' });
  const auditButton = h('button', { type: 'button', class: 'button button-secondary' }, 'View change history');
  auditButton.addEventListener('click', () => loadRuleSourceHistory(auditContainer, auditButton, source.id));
  details.append(summary,
    h('div', { class: 'owner-source-body' },
      h('dl', { class: 'owner-source-meta' },
        h('div', {}, h('dt', {}, source.sourceKind === 'google_drive' ? 'Source collection' : 'Repository'), h('dd', {}, source.repositoryUrl
          ? h('a', { href: source.repositoryUrl, target: '_blank', rel: 'noopener noreferrer' }, source.repository)
          : source.sourceKind === 'google_drive' ? 'Google Drive · linked artifact' : `${source.repository} · current application`)),
        h('div', {}, h('dt', {}, source.sourceKind === 'google_drive' ? 'Drive file modified' : 'Pinned commit'), h('dd', {}, h('code', {}, source.sourceKind === 'google_drive'
          ? dateTime(source.paths[0]?.modifiedAt || source.commit)
          : source.commit))),
        h('div', {}, h('dt', {}, 'Program scope'), h('dd', {}, source.programs.length ? source.programs.join(', ') : 'None identified')),
        h('div', {}, h('dt', {}, 'Jurisdiction scope'), h('dd', {}, text(source.jurisdictionScope))),
        h('div', {}, h('dt', {}, 'Category'), h('dd', {}, text(source.category))),
        h('div', {}, h('dt', {}, source.sourceKind === 'google_drive' ? 'File type' : 'Inventory snapshot'), h('dd', {}, text(source.sourceKind === 'google_drive'
          ? source.paths[0]?.mimeType
          : source.snapshotDate))),
        h('div', {}, h('dt', {}, 'Record state'), h('dd', {}, source.current ? 'Current snapshot' : 'Older snapshot'))),
      h('p', { class: 'owner-source-copy' }, text(source.notes)),
      h('h4', {}, source.sourceKind === 'google_drive' ? 'Linked Drive artifact' : 'Source paths'),
      sourceLinks,
      form,
      h('div', { class: 'owner-source-history-heading' }, auditButton),
      auditContainer));
  return details;
}

export function ruleSourceRegistrySection() {
  let filters = { search: '', repository: '', category: '', program: '', sourceReviewStatus: '', transferStatus: '' };
  let offset = 0;
  let currentLimit = 40;
  const content = h('div', { class: 'owner-source-results', 'aria-live': 'polite', 'aria-busy': 'true' });
  const search = h('input', { class: 'input input-wide', id: 'source-search', type: 'search', maxlength: '200', placeholder: 'Search source titles, paths, programs' });
  const repository = h('select', { class: 'input input-wide', id: 'source-repository' }, h('option', { value: '' }, 'All repositories'));
  const category = h('select', { class: 'input input-wide', id: 'source-category' }, h('option', { value: '' }, 'All categories'));
  const program = h('select', { class: 'input input-wide', id: 'source-program' }, h('option', { value: '' }, 'All programs'));
  const sourceReviewStatus = h('select', { class: 'input input-wide', id: 'source-review-filter' },
    h('option', { value: '' }, 'All review statuses'),
    ...Object.entries(SOURCE_REVIEW_LABELS).map(([value, label]) => h('option', { value }, label)));
  const transferStatus = h('select', { class: 'input input-wide', id: 'source-transfer-filter' },
    h('option', { value: '' }, 'All transfer statuses'),
    ...Object.entries(SOURCE_TRANSFER_LABELS).map(([value, label]) => h('option', { value }, label)));
  const status = h('p', { class: 'owner-source-count', role: 'status', 'aria-live': 'polite' });
  const previous = h('button', { type: 'button', class: 'button button-secondary' }, 'Previous');
  const next = h('button', { type: 'button', class: 'button button-secondary' }, 'Next');
  const pagination = h('div', { class: 'owner-source-pagination' }, previous, next);

  async function loadSources() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading provenance records…'));
    try {
      const params = new URLSearchParams();
      Object.entries({ ...filters, limit: currentLimit, offset }).forEach(([key, value]) => {
        if (value !== '' && value !== undefined) params.set(key, String(value));
      });
      const result = await api(`/api/platform/rule-sources?${params.toString()}`);
      const sources = Array.isArray(result?.sources) ? result.sources : [];
      const categories = Array.isArray(result?.categories)
        ? result.categories
        : [...new Set(sources.map((entry) => entry.category))].sort();
      const programs = Array.isArray(result?.programs)
        ? result.programs
        : [...new Set(sources.flatMap((entry) => entry.programs))].sort();
      const repositories = Array.isArray(result?.repositories) ? result.repositories : [];
      const setOptions = (select, values, label, currentValue) => {
        select.replaceChildren(h('option', { value: '' }, label),
          ...values.map((value) => h('option', { value, selected: value === currentValue }, value)));
      };
      setOptions(repository, [...new Set(repositories.map((entry) => entry.name))], 'All source collections', filters.repository);
      setOptions(category, categories, 'All categories', filters.category);
      setOptions(program, programs, 'All programs', filters.program);
      const from = result.total ? result.offset + 1 : 0;
      const to = Math.min(result.total, result.offset + result.limit);
      status.textContent = `${from}–${to} of ${result.total} source records · ${repositories.length} source collections indexed`;
      previous.disabled = result.offset <= 0;
      next.disabled = result.offset + result.limit >= result.total;
      content.replaceChildren(sources.length
        ? h('div', { class: 'owner-source-list' }, ...sources.map((source) => sourceRecord(source, loadSources)))
        : h('div', { class: 'owner-source-empty' }, h('strong', {}, 'No matching source records'), h('span', {}, 'Change the filters or search terms to see other repository artifacts.')));
    } catch (error) {
      content.replaceChildren(h('div', { class: 'owner-history-error' },
        h('strong', {}, 'Source registry could not be loaded'),
        h('p', {}, error.message || 'Retry to load the repository provenance records.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadSources }, 'Retry registry')));
      status.textContent = 'Source registry unavailable';
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  const filterForm = h('form', { class: 'owner-source-filter-form', onsubmit: (event) => {
    event.preventDefault();
    filters = {
      search: search.value.trim(),
      repository: repository.value,
      category: category.value,
      program: program.value,
      sourceReviewStatus: sourceReviewStatus.value,
      transferStatus: transferStatus.value,
    };
    offset = 0;
    loadSources();
  } },
    labelledField('Search', search, null, search.id),
    labelledField('Repository', repository, null, repository.id),
    labelledField('Category', category, null, category.id),
    labelledField('Program', program, null, program.id),
    labelledField('Source review', sourceReviewStatus, null, sourceReviewStatus.id),
    labelledField('Code transfer', transferStatus, null, transferStatus.id),
    h('div', { class: 'owner-form-actions' }, h('button', { type: 'submit', class: 'button' }, 'Apply filters')));
  previous.addEventListener('click', () => { offset = Math.max(0, offset - currentLimit); loadSources(); });
  next.addEventListener('click', () => { offset += currentLimit; loadSources(); });
  const section = h('section', { class: 'owner-card owner-source-registry', 'aria-labelledby': 'owner-source-title' },
    h('div', { class: 'owner-section-heading owner-source-heading' },
      h('div', {}, h('span', { class: 'owner-kicker' }, 'CODE AND POLICY PROVENANCE'),
        h('h2', { id: 'owner-source-title' }, 'Rules and provenance registry'),
        h('p', { class: 'owner-section-copy' }, 'Find policy sources and reusable rule implementations. Review citations, verification status and transfer history.')),
      h('span', { class: 'owner-count' }, 'OWNER ONLY')),
    h('div', { class: 'owner-rule-note owner-source-warning' },
      h('strong', {}, 'Source review does not activate policy'),
      h('span', {}, 'This register records evidence and code references, not agency determinations. Review current primary sources and test rule transfers before activating policy through the agency’s policy controls.')),
    h('p', { class: 'owner-section-copy' }, h('a', { href: '/api/platform/program-parameter-candidates' },
      'View staged program parameters (JSON)'), ' · Imported values, dates, and source status are retained for review and are not executable.'),
    h('p', { class: 'owner-section-copy' }, h('a', { href: '/platform-reference-publication.html' },
      'Publish shared reviewed reference tables'), ' · Preview dates and publish cited replacements separately from candidate evidence.'),
    filterForm,
    status,
    content,
    pagination);
  loadSources();
  return section;
}
