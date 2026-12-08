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

function administrationFields(catalog) {
  const suffix = ++nextFieldId;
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
      h('div', { class: 'field owner-source-field owner-agency-static-role' },
        h('span', {}, 'Agency role'),
        h('p', {}, 'Program administrator')),
      labelledField('Program', program, 'Choose the exact code used by the installed rule release.', program.id),
      labelledField('Jurisdiction', jurisdiction, 'Select the legal geography supported by the source.', jurisdiction.id),
      labelledField('Official source URL', sourceUrl, 'The app records this link but does not fetch it.', sourceUrl.id),
      labelledField('Citation', citation, 'Identify the law, regulation, or official agency publication.', citation.id),
      labelledField('Exact source excerpt', quote, 'Copy the text that supports this agency role and scope.', quote.id),
      labelledField('Date checked', checkedOn, 'Record when the cited source was checked.', checkedOn.id),
      labelledField('Effective from', effectiveFrom, 'Leave blank when the source does not state a start date.', effectiveFrom.id),
      labelledField('Effective through', effectiveTo, 'Leave blank when the source does not state an end date.', effectiveTo.id)),
    values: () => ({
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

function administrationForm(catalog, { submitLabel, onSubmit }) {
  const fields = administrationFields(catalog);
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
        status.append(notice('Program-administration relationship recorded.', 'success'));
      } catch (error) {
        status.append(notice(error.message || 'The program-administration relationship could not be recorded.'));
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
  const serviceConfigured = agency.agencyServiceConfigured === true;
  const administrations = Array.isArray(agency.programAdministrations) ? agency.programAdministrations : [];
  const administrationList = administrations.length
    ? h('ul', { class: 'owner-agency-relationship-list' }, ...administrations.map((administration) => h('li', {},
      h('strong', {}, 'Program administrator'),
      h('span', {}, `${text(administration.programCode)} · ${text(administration.jurisdictionCode)}`),
      h('span', { class: 'owner-agency-status' }, administration.status === 'recorded' ? 'Current record' : 'Retired'),
      h('dl', { class: 'owner-agency-evidence' },
        h('div', {}, h('dt', {}, 'Source'), h('dd', {}, sourceLink(administration.sourceUrl))),
        h('div', {}, h('dt', {}, 'Citation'), h('dd', {}, text(administration.citation))),
        h('div', {}, h('dt', {}, 'Date checked'), h('dd', {}, text(administration.sourceCheckedOn))),
        h('div', {}, h('dt', {}, 'Effective dates'), h('dd', {},
          administration.effectiveFrom || administration.effectiveTo
            ? `${administration.effectiveFrom || 'Start not stated'} to ${administration.effectiveTo || 'No end stated'}`
            : 'Not stated by source'))),
      h('blockquote', { class: 'owner-agency-quote' }, text(administration.sourceQuote)))) )
    : h('p', {}, 'No program-administration relationships are recorded.');

  const actions = h('div', { class: 'owner-form-actions owner-agency-record-actions' });
  if (serviceConfigured && agency.status === 'recorded') {
    actions.append(h('button', {
      type: 'button', class: 'button button-secondary',
      onclick: (event) => openCasework(agency, event.currentTarget),
    }, 'Open casework'));
  } else {
    actions.append(h('span', { class: 'owner-agency-service-state' },
      serviceConfigured ? 'Agency service configured; this record is retired.' : 'No agency service is configured.'));
  }
  if (agency.status === 'recorded') {
    const add = h('details', { class: 'owner-agency-add-relationship' });
    add.append(h('summary', {}, 'Add program-administration scope'),
      administrationForm(catalog, {
        submitLabel: 'Record administration',
        onSubmit: async (input) => {
          await api(`/api/platform/agencies/${encodeURIComponent(agency.agencyId)}/program-administrations`, {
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
      disabled: serviceConfigured,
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
    h('span', { class: `owner-owner-state ${serviceConfigured ? 'is-configured' : 'is-missing'}` },
      h('span', { class: 'owner-state-dot', 'aria-hidden': 'true' }),
      serviceConfigured ? 'Agency service configured' : 'No agency account or client record; casework is not configured'),
    h('dl', { class: 'owner-agency-evidence' },
      h('div', {}, h('dt', {}, 'Agency identity source'), h('dd', {}, sourceLink(identity.sourceUrl))),
      h('div', {}, h('dt', {}, 'Citation'), h('dd', {}, text(identity.citation))),
      h('div', {}, h('dt', {}, 'Date checked'), h('dd', {}, text(identity.checkedOn))),
      h('div', {}, h('dt', {}, 'Exact source excerpt'),
        h('dd', {}, h('blockquote', { class: 'owner-agency-quote' }, text(identity.quote))))),
    administrationList,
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
      'This records public agency identity and program-administrator scopes. It does not create an agency account, client record, application, or casework access.'),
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
    const firstAdministration = administrationFields(catalog);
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
              programAdministrations: [firstAdministration.values()],
            },
          });
          createForm.reset();
          createStatus.append(notice('Agency and its program-administrator scope were recorded.', 'success'));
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
      h('legend', {}, 'First program-administrator scope'),
      h('p', { class: 'owner-section-copy' },
        'Add other program and jurisdiction scopes to this same agency record after saving. Rule-issuer information stays with the rule and its source record.'),
      firstAdministration.container),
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
            : 'Record an administering agency from source material. This does not create an account, client record, or casework access.')));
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
          'One agency can have multiple program-administrator scopes across jurisdiction layers. Rule-issuer information belongs to the rule and its source record. An agency record is not a client account or active casework service.')),
      count),
    registration,
    searchForm,
    resultStatus,
    content,
    pagination);
  loadRecords();
  return section;
}
