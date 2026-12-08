import { api, h } from '/shared.js';
import { labelledField, notice, text } from './ui.js';

const PAGE_SIZE = 25;
let nextFieldId = 0;

function safeSourceLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function sourceLink(value) {
  const href = safeSourceLink(value);
  return href
    ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, href)
    : h('span', {}, text(value, 'No source link recorded'));
}

function selectControl(id, values, prompt) {
  return h('select', { class: 'input input-wide', id, required: true },
    h('option', { value: '', selected: true, disabled: true }, prompt),
    ...values.map((value) => h('option', { value }, value)));
}

function relationshipFields(catalog) {
  const suffix = ++nextFieldId;
  const role = selectControl(`agency-role-${suffix}`, ['issuer', 'administrator'], 'Choose the agency role');
  const program = selectControl(`agency-program-${suffix}`, catalog.programs, 'Choose a program');
  const jurisdiction = selectControl(`agency-jurisdiction-${suffix}`, catalog.jurisdictions, 'Choose a jurisdiction');
  const sourceUrl = h('input', {
    class: 'input input-wide', id: `agency-source-url-${suffix}`,
    type: 'url', maxlength: '2048', autocomplete: 'url', required: true,
  });
  const citation = h('input', {
    class: 'input input-wide', id: `agency-citation-${suffix}`,
    type: 'text', maxlength: '2000', required: true,
  });
  const quote = h('textarea', {
    class: 'input input-wide', id: `agency-quote-${suffix}`,
    rows: '4', maxlength: '20000', required: true,
  });
  const checkedOn = h('input', {
    class: 'input input-wide', id: `agency-checked-${suffix}`,
    type: 'date', required: true,
  });
  const effectiveFrom = h('input', {
    class: 'input input-wide', id: `agency-effective-from-${suffix}`, type: 'date',
  });
  const effectiveTo = h('input', {
    class: 'input input-wide', id: `agency-effective-to-${suffix}`, type: 'date',
  });
  return {
    container: h('div', { class: 'owner-agency-form-grid' },
      labelledField('Agency role', role, 'Record issuer and administrator relationships separately.', role.id),
      labelledField('Program', program, 'Choose the exact code used by the installed rule release.', program.id),
      labelledField('Jurisdiction', jurisdiction, 'Select the legal geography supported by the source.', jurisdiction.id),
      labelledField('Official source URL', sourceUrl, 'The app records this link but does not fetch it.', sourceUrl.id),
      labelledField('Citation', citation, 'Identify the law, regulation, or official agency publication.', citation.id),
      labelledField('Exact source excerpt', quote, 'Copy the text that supports this agency role and scope.', quote.id),
      labelledField('Date checked', checkedOn, 'Record when the cited source was checked.', checkedOn.id),
      labelledField('Effective from', effectiveFrom, 'Leave blank when the source does not state a start date.', effectiveFrom.id),
      labelledField('Effective through', effectiveTo, 'Leave blank when the source does not state an end date.', effectiveTo.id)),
    values: () => ({
      authorityRole: role.value,
      programCode: program.value,
      jurisdictionCode: jurisdiction.value,
      sourceUrl: sourceUrl.value,
      citation: citation.value,
      quote: quote.value,
      sourceCheckedOn: checkedOn.value,
      effectiveFrom: effectiveFrom.value || null,
      effectiveTo: effectiveTo.value || null,
    }),
  };
}

function relationshipForm(catalog, { submitLabel, onSubmit }) {
  const fields = relationshipFields(catalog);
  const status = h('div', { class: 'owner-form-status', role: 'status', 'aria-live': 'polite' });
  const submit = h('button', { type: 'submit', class: 'button' }, submitLabel);
  const form = h('form', {
    class: 'owner-form owner-agency-form',
    onsubmit: async (event) => {
      event.preventDefault();
      status.replaceChildren();
      submit.disabled = true;
      try {
        await onSubmit(fields.values());
        form.reset();
        status.append(notice('Authority relationship recorded.', 'success'));
      } catch (error) {
        status.append(notice(error.message || 'The authority relationship could not be recorded.'));
      } finally {
        submit.disabled = false;
      }
    },
  },
  fields.container,
  h('div', { class: 'owner-form-actions' }, submit),
  status);
  return form;
}

function agencyRecord(agency, catalog, openCasework, onChanged) {
  const details = h('details', { class: 'owner-agency-record' });
  details.append(h('summary', { class: 'owner-agency-summary' },
    h('span', { class: 'owner-agency-summary-name' }, text(agency.displayName, agency.legalName)),
    h('span', { class: `owner-agency-status ${agency.status === 'recorded' ? 'is-recorded' : 'is-retired'}` },
      agency.status === 'recorded' ? 'Recorded authority' : 'Retired record')));

  const status = h('div', { class: 'owner-form-status', role: 'status', 'aria-live': 'polite' });
  const identity = agency.identityEvidence || {};
  const workspace = agency.workspaceConfigured === true;
  const relationships = Array.isArray(agency.relationships) ? agency.relationships : [];
  const relationshipList = relationships.length
    ? h('ul', { class: 'owner-agency-relationship-list' }, ...relationships.map((relationship) => h('li', {},
      h('strong', {}, relationship.authorityRole === 'issuer' ? 'Issuer' : 'Administrator'),
      h('span', {}, `${text(relationship.programCode)} · ${text(relationship.jurisdictionCode)}`),
      h('span', { class: 'owner-agency-status' }, relationship.status === 'recorded' ? 'Current record' : 'Retired'),
      h('dl', { class: 'owner-agency-evidence' },
        h('div', {}, h('dt', {}, 'Source'), h('dd', {}, sourceLink(relationship.sourceUrl))),
        h('div', {}, h('dt', {}, 'Citation'), h('dd', {}, text(relationship.citation))),
        h('div', {}, h('dt', {}, 'Date checked'), h('dd', {}, text(relationship.sourceCheckedOn))),
        h('div', {}, h('dt', {}, 'Effective dates'), h('dd', {},
          relationship.effectiveFrom || relationship.effectiveTo
            ? `${relationship.effectiveFrom || 'Start not stated'} to ${relationship.effectiveTo || 'No end stated'}`
            : 'Not stated by source'))),
      h('blockquote', { class: 'owner-agency-quote' }, text(relationship.sourceQuote)))) )
    : h('p', {}, 'No authority relationships are recorded.');

  const actions = h('div', { class: 'owner-form-actions owner-agency-record-actions' });
  if (workspace && agency.status === 'recorded') {
    actions.append(h('button', {
      type: 'button', class: 'button button-secondary',
      onclick: (event) => openCasework(agency, event.currentTarget),
    }, 'Open casework'));
  } else {
    actions.append(h('span', { class: 'owner-agency-workspace-state' },
      workspace ? 'Workspace configured; this record is retired.' : 'No agency workspace is configured.'));
  }
  if (agency.status === 'recorded') {
    const add = h('details', { class: 'owner-agency-add-relationship' });
    add.append(h('summary', {}, 'Add program or jurisdiction relationship'),
      relationshipForm(catalog, {
        submitLabel: 'Record relationship',
        onSubmit: async (input) => {
          await api(`/api/platform/agencies/${encodeURIComponent(agency.agencyId)}/relationships`, {
            method: 'POST',
            body: input,
          });
          add.open = false;
          await onChanged();
        },
      }));
    actions.append(add);
    const retire = h('button', {
      type: 'button',
      class: 'button button-secondary',
      disabled: workspace,
      onclick: async () => {
        if (!window.confirm('Retire this agency registry record? Its source and audit history will remain.')) return;
        retire.disabled = true;
        try {
          await api(`/api/platform/agencies/${encodeURIComponent(agency.agencyId)}/retire`, {
            method: 'POST',
            body: {},
          });
          await onChanged();
        } catch (error) {
          status.replaceChildren(notice(error.message || 'The agency record could not be retired.'));
        } finally {
          retire.disabled = false;
        }
      },
    }, 'Retire record');
    actions.append(retire);
  }

  details.append(h('div', { class: 'owner-agency-record-body' },
    h('p', { class: 'owner-agency-identity' }, text(agency.legalName)),
    h('span', { class: `owner-owner-state ${workspace ? 'is-configured' : 'is-missing'}` },
      h('span', { class: 'owner-state-dot', 'aria-hidden': 'true' }),
      workspace ? 'Workspace configured' : 'Registry entry only; no account or client record created'),
    h('dl', { class: 'owner-agency-evidence' },
      h('div', {}, h('dt', {}, 'Agency identity source'), h('dd', {}, sourceLink(identity.sourceUrl))),
      h('div', {}, h('dt', {}, 'Citation'), h('dd', {}, text(identity.citation))),
      h('div', {}, h('dt', {}, 'Date checked'), h('dd', {}, text(identity.checkedOn))),
      h('div', {}, h('dt', {}, 'Exact source excerpt'),
        h('dd', {}, h('blockquote', { class: 'owner-agency-quote' }, text(identity.quote))))),
    relationshipList,
    actions,
    status));
  return details;
}

export function agencyRegistrySection(openCasework) {
  let catalog = null;
  let offset = 0;
  let statusFilter = 'recorded';
  const content = h('div', { class: 'owner-agency-results', 'aria-live': 'polite', 'aria-busy': 'true' });
  const resultStatus = h('p', { class: 'owner-directory-result-count', role: 'status', 'aria-live': 'polite' });
  const count = h('span', { class: 'owner-count', id: 'owner-agency-count' }, 'Loading');
  const search = h('input', {
    class: 'input input-wide',
    id: 'owner-agency-search',
    type: 'search',
    maxlength: '200',
    autocomplete: 'off',
  });
  const status = h('select', { class: 'input input-wide', id: 'owner-agency-status-filter' },
    h('option', { value: 'recorded' }, 'Current authority records'),
    h('option', { value: 'retired' }, 'Retired authority records'),
    h('option', { value: 'all' }, 'All authority records'));
  const previous = h('button', { type: 'button', class: 'button button-secondary' }, 'Previous');
  const next = h('button', { type: 'button', class: 'button button-secondary' }, 'Next');
  const pagination = h('div', { class: 'owner-source-pagination' }, previous, next);
  const searchForm = h('form', {
    class: 'owner-agency-filter-form',
    onsubmit: (event) => {
      event.preventDefault();
      offset = 0;
      loadRecords();
    },
  },
  labelledField('Search agency names', search, null, search.id),
  labelledField('Record status', status, null, status.id),
  h('div', { class: 'owner-form-actions' }, h('button', { type: 'submit', class: 'button button-secondary' }, 'Search')));
  const registrationContent = h('div', { class: 'owner-agency-registration-form', role: 'status' },
    'Loading the program and jurisdiction catalog…');
  const registration = h('details', { class: 'owner-agency-registration' },
    h('summary', {}, 'Record an administering agency'),
    h('p', { class: 'owner-section-copy' },
      'This records public agency identity and authority relationships. It does not create an agency account, client record, application, or workspace.'),
    registrationContent);

  function renderRegistration() {
    const identityName = h('input', {
      class: 'input input-wide', id: 'owner-agency-legal-name',
      type: 'text', maxlength: '200', autocomplete: 'organization', required: true,
    });
    const displayName = h('input', {
      class: 'input input-wide', id: 'owner-agency-display-name',
      type: 'text', maxlength: '120', autocomplete: 'organization', required: true,
    });
    const identityUrl = h('input', {
      class: 'input input-wide', id: 'owner-agency-identity-url',
      type: 'url', maxlength: '2048', autocomplete: 'url', required: true,
    });
    const identityCitation = h('input', {
      class: 'input input-wide', id: 'owner-agency-identity-citation',
      type: 'text', maxlength: '2000', required: true,
    });
    const identityQuote = h('textarea', {
      class: 'input input-wide', id: 'owner-agency-identity-quote',
      rows: '3', maxlength: '20000', required: true,
    });
    const identityChecked = h('input', {
      class: 'input input-wide', id: 'owner-agency-identity-checked',
      type: 'date', required: true,
    });
    const firstRelationship = relationshipFields(catalog);
    const createStatus = h('div', { class: 'owner-form-status', role: 'status', 'aria-live': 'polite' });
    const createButton = h('button', { type: 'submit', class: 'button' }, 'Record agency');
    const createForm = h('form', {
      class: 'owner-form owner-agency-form',
      onsubmit: async (event) => {
        event.preventDefault();
        createStatus.replaceChildren();
        createButton.disabled = true;
        try {
          await api('/api/platform/agencies', {
            method: 'POST',
            body: {
              legalName: identityName.value,
              displayName: displayName.value,
              identitySourceUrl: identityUrl.value,
              identityCitation: identityCitation.value,
              identityQuote: identityQuote.value,
              identityCheckedOn: identityChecked.value,
              relationships: [firstRelationship.values()],
            },
          });
          createForm.reset();
          createStatus.append(notice('Agency and its first authority relationship were recorded.', 'success'));
          offset = 0;
          statusFilter = 'recorded';
          status.value = statusFilter;
          await loadRecords();
        } catch (error) {
          createStatus.append(notice(error.message || 'The agency record could not be created.'));
        } finally {
          createButton.disabled = false;
        }
      },
    },
    h('div', { class: 'owner-agency-form-grid' },
      labelledField('Legal agency name', identityName, 'Use the name stated by the official authority source.', identityName.id),
      labelledField('Display name', displayName, 'Use a name staff and residents will recognize.', displayName.id),
      labelledField('Official identity source URL', identityUrl, 'The app records this source; it does not fetch the link.', identityUrl.id),
      labelledField('Identity citation', identityCitation, 'Identify the official page or publication.', identityCitation.id),
      labelledField('Exact identity excerpt', identityQuote, 'Copy text that identifies the agency.', identityQuote.id),
      labelledField('Identity source checked', identityChecked, 'Record when the cited source was checked.', identityChecked.id)),
    h('fieldset', { class: 'owner-agency-relationship-form' },
      h('legend', {}, 'First program and jurisdiction relationship'),
      h('p', { class: 'owner-section-copy' },
        'Issuer and administrator are separate roles. Add other programs and jurisdiction layers to this same agency record after saving.'),
      firstRelationship.container),
    h('div', { class: 'owner-form-actions' }, createButton),
    createStatus);
    registrationContent.replaceChildren(createForm);
  }

  async function loadRecords() {
    content.setAttribute('aria-busy', 'true');
    content.replaceChildren(h('p', { role: 'status' }, 'Loading agency records…'));
    try {
      if (!catalog) {
        catalog = await api('/api/platform/agency-registry/catalog');
        renderRegistration();
      }
      const params = new URLSearchParams({
        search: search.value.trim(),
        status: statusFilter,
        limit: String(PAGE_SIZE),
        offset: String(offset),
      });
      const result = await api(`/api/platform/agencies?${params}`);
      const records = Array.isArray(result.records) ? result.records : [];
      const from = result.total ? result.offset + 1 : 0;
      const to = Math.min(result.total, result.offset + result.limit);
      resultStatus.textContent = `${from}–${to} of ${result.total} agency records`;
      count.textContent = `${result.total} ${result.total === 1 ? 'agency' : 'agencies'}`;
      previous.disabled = result.offset <= 0;
      next.disabled = result.offset + result.limit >= result.total;
      content.replaceChildren(records.length
        ? h('div', { class: 'owner-agency-record-list' },
          ...records.map((agency) => agencyRecord(agency, catalog, openCasework, loadRecords)))
        : h('div', { class: 'owner-empty-agencies' },
          h('strong', {}, search.value.trim() ? 'No matching agency records' : 'No agency records yet'),
          h('span', {}, search.value.trim()
            ? 'Change the search or record status.'
            : 'Record an administering authority from source material. This does not create an account, client record, or workspace.')));
    } catch (error) {
      count.textContent = 'Unavailable';
      content.replaceChildren(h('div', { class: 'owner-history-error' },
        h('strong', {}, 'Agency registry could not be loaded'),
        h('p', {}, error.message || 'Retry to load agency records.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadRecords }, 'Retry registry')));
      resultStatus.textContent = 'Agency registry unavailable';
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  status.addEventListener('change', () => {
    statusFilter = status.value;
    offset = 0;
    loadRecords();
  });
  previous.addEventListener('click', () => {
    offset = Math.max(0, offset - PAGE_SIZE);
    loadRecords();
  });
  next.addEventListener('click', () => {
    offset += PAGE_SIZE;
    loadRecords();
  });

  const section = h('section', { class: 'owner-card owner-agencies-card', 'aria-labelledby': 'owner-agencies-title' },
    h('div', { class: 'owner-section-heading' },
      h('div', {},
        h('span', { class: 'owner-kicker' }, 'ONE AGENCY REGISTRY'),
        h('h2', { id: 'owner-agencies-title' }, 'Agency registry'),
        h('p', { class: 'owner-section-copy' },
          'One authority identity can have multiple issuer and administrator relationships across program and jurisdiction layers. An agency registry entry is not a client or a workspace.')),
      count),
    registration,
    searchForm,
    resultStatus,
    content,
    pagination);
  loadRecords();
  return section;
}
