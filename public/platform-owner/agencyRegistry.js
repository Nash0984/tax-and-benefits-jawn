import { api, h } from '/shared.js';
import { labelledField, notice, text } from './ui.js';

const PAGE_SIZE = 25;
let fieldSequence = 0;

function safeSourceLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function sourceLink(value, label = 'Open official source') {
  const href = safeSourceLink(value);
  return href
    ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label)
    : h('span', {}, 'No verified source link');
}

function inputControl({ id, type = 'text', list, required = false, maxLength, value = '' }) {
  return h('input', {
    class: 'input input-wide',
    id,
    type,
    ...(list ? { list } : {}),
    ...(maxLength ? { maxlength: String(maxLength) } : {}),
    ...(required ? { required: true } : {}),
    value,
  });
}

function datalist(id, values) {
  return h('datalist', { id }, ...values.map((value) => h('option', { value })));
}

function selectControl(id, values, prompt, current = '') {
  return h('select', { class: 'input input-wide', id, required: true },
    h('option', { value: '', selected: !current, disabled: true }, prompt),
    ...values.map((value) => h('option', { value, selected: value === current }, value)));
}

function evidenceControls(prefix, { includeEffectiveDates = true } = {}) {
  const suffix = `${prefix}-${++fieldSequence}`;
  const sourceUrl = inputControl({ id: `${suffix}-source-url`, type: 'url', required: true, maxLength: 2048 });
  const citation = inputControl({ id: `${suffix}-citation`, required: true, maxLength: 2000 });
  const quote = h('textarea', {
    class: 'input input-wide', id: `${suffix}-quote`, rows: '4', maxlength: '20000', required: true,
  });
  const checkedOn = inputControl({ id: `${suffix}-checked`, type: 'date', required: true });
  const effectiveFrom = includeEffectiveDates ? inputControl({ id: `${suffix}-effective-from`, type: 'date' }) : null;
  const effectiveTo = includeEffectiveDates ? inputControl({ id: `${suffix}-effective-to`, type: 'date' }) : null;
  return {
    controls: [
      labelledField('Official source URL', sourceUrl, 'Use an HTTPS page or publication.', sourceUrl.id),
      labelledField('Citation', citation, 'Identify the relevant rule, policy, or official service page.', citation.id),
      labelledField('Exact source excerpt', quote, 'Copy the words that support this specific role and scope.', quote.id),
      labelledField('Date checked', checkedOn, 'Record when the source was reviewed.', checkedOn.id),
      ...(includeEffectiveDates ? [
        labelledField('Effective from', effectiveFrom, 'Leave blank unless the source gives a start date.', effectiveFrom.id),
        labelledField('Effective through', effectiveTo, 'Leave blank unless the source gives an end date.', effectiveTo.id),
      ] : []),
    ],
    values: () => ({
      sourceUrl: sourceUrl.value,
      citation: citation.value,
      quote: quote.value,
      sourceCheckedOn: checkedOn.value,
      ...(includeEffectiveDates ? {
        effectiveFrom: effectiveFrom.value || null,
        effectiveTo: effectiveTo.value || null,
      } : {}),
    }),
  };
}

function scopeControls(catalog, prefix, { includeRole = false, optionalProgram = false, roles = catalog.roles } = {}) {
  const suffix = `${prefix}-${++fieldSequence}`;
  const programListId = `${suffix}-program-options`;
  const jurisdictionListId = `${suffix}-jurisdiction-options`;
  const program = inputControl({
    id: `${suffix}-program`,
    list: programListId,
    required: !optionalProgram,
    maxLength: 80,
  });
  const jurisdiction = inputControl({
    id: `${suffix}-jurisdiction`,
    list: jurisdictionListId,
    required: true,
    maxLength: 80,
  });
  const role = includeRole
    ? selectControl(`${suffix}-role`, roles, 'Choose the supported agency role')
    : null;
  return {
    controls: [
      ...(role ? [labelledField('Agency role', role, 'Choose only the role supported by the cited source.', role.id)] : []),
      labelledField('Program code', program, 'Suggestions come from the installed rule release and saved database records.', program.id),
      datalist(programListId, catalog.programs),
      labelledField('Jurisdiction code', jurisdiction, 'Enter the precise geographic authority scope.', jurisdiction.id),
      datalist(jurisdictionListId, catalog.jurisdictions),
    ],
    values: () => ({
      ...(role ? { agencyRole: role.value } : {}),
      programCode: program.value.trim() || null,
      jurisdictionCode: jurisdiction.value,
    }),
  };
}

function relationshipForm({ title, submitLabel, controls, getValues, onSubmit }) {
  const status = h('div', { class: 'owner-form-status', role: 'status', 'aria-live': 'polite' });
  const submit = h('button', { type: 'submit', class: 'button' }, submitLabel);
  const form = h('form', {
    class: 'owner-form owner-agency-form',
    onsubmit: async (event) => {
      event.preventDefault();
      status.replaceChildren();
      submit.disabled = true;
      try {
        await onSubmit(getValues());
        form.reset();
        status.append(notice(`${title} saved.`, 'success'));
      } catch (error) {
        status.append(notice(error.message || `${title} could not be saved.`));
      } finally {
        submit.disabled = false;
      }
    },
  }, h('div', { class: 'owner-agency-form-grid' }, ...controls),
  h('div', { class: 'owner-form-actions' }, submit), status);
  return form;
}

function relationshipPanel(title, records, renderRecord, emptyMessage) {
  return h('section', { class: 'owner-agency-subsection', 'aria-label': title },
    h('h4', {}, title),
    records.length
      ? h('ul', { class: 'owner-agency-relationship-list' }, ...records.map(renderRecord))
      : h('p', { class: 'owner-section-copy' }, emptyMessage));
}

function evidenceListItem(record, roleLabel, agency, { retirePath, onChanged, status } = {}) {
  const effectiveDates = record.effectiveFrom || record.effectiveTo
    ? `${record.effectiveFrom || 'Start not stated'} to ${record.effectiveTo || 'End not stated'}`
    : 'No effective dates stated';
  const item = h('li', { class: 'owner-agency-evidence-item' },
    h('div', { class: 'owner-agency-evidence-heading' },
      h('strong', {}, roleLabel),
      h('span', {}, [record.programCode, record.jurisdictionCode].filter(Boolean).join(' · ') || 'All listed programs'),
      h('span', { class: `owner-agency-status ${record.status === 'recorded' ? 'is-recorded' : 'is-retired'}` },
        record.status === 'recorded' ? 'Recorded' : 'Retired')),
    h('dl', { class: 'owner-agency-evidence' },
      h('div', {}, h('dt', {}, 'Citation'), h('dd', {}, text(record.citation))),
      h('div', {}, h('dt', {}, 'Source'), h('dd', {}, sourceLink(record.sourceUrl))),
      h('div', {}, h('dt', {}, 'Checked'), h('dd', {}, text(record.sourceCheckedOn))),
      h('div', {}, h('dt', {}, 'Effective dates'), h('dd', {}, effectiveDates)),
      ...(record.scope ? [h('div', {}, h('dt', {}, 'Geographic scope'), h('dd', {}, text(record.scope)))] : [])),
    record.sourceQuote ? h('blockquote', { class: 'owner-agency-quote' }, text(record.sourceQuote)) : null);
  if (retirePath && record.status === 'recorded') {
    const button = h('button', {
      type: 'button',
      class: 'button button-secondary',
      onclick: async () => {
        button.disabled = true;
        try {
          await api(retirePath, { method: 'POST', body: {} });
          await onChanged();
        } catch (error) {
          status.replaceChildren(notice(error.message || 'The relationship could not be retired.'));
        } finally {
          button.disabled = false;
        }
      },
    }, 'Retire relationship');
    item.append(h('div', { class: 'owner-form-actions' }, button));
  }
  return item;
}

function canResolve(scope, agency) {
  const relationship = agency.programRelationships.some((item) => item.status === 'recorded'
    && item.programCode.toLowerCase() === scope.programCode.toLowerCase()
    && item.jurisdictionCode.toLowerCase() === scope.jurisdictionCode.toLowerCase());
  const authority = agency.jurisdictionAuthorities.some((item) => item.status === 'recorded'
    && item.jurisdictionCode.toLowerCase() === scope.jurisdictionCode.toLowerCase()
    && (item.programCode == null || item.programCode.toLowerCase() === scope.programCode.toLowerCase()));
  return relationship && authority;
}

function unresolvedListItem(scope, agency, onChanged, status) {
  const item = h('li', { class: 'owner-agency-evidence-item' },
    h('div', { class: 'owner-agency-evidence-heading' },
      h('strong', {}, `${text(scope.programCode)} · ${text(scope.jurisdictionCode)}`),
      h('span', { class: 'owner-agency-status is-unresolved' }, 'Unresolved')),
    h('dl', { class: 'owner-agency-evidence' },
      h('div', {}, h('dt', {}, 'Citation'), h('dd', {}, text(scope.citation))),
      h('div', {}, h('dt', {}, 'Source'), h('dd', {}, sourceLink(scope.sourceUrl))),
      h('div', {}, h('dt', {}, 'Checked'), h('dd', {}, text(scope.sourceCheckedOn))),
      h('div', {}, h('dt', {}, 'Review reason'), h('dd', {}, text(scope.reason)))),
    h('blockquote', { class: 'owner-agency-quote' }, text(scope.sourceQuote)));
  if (canResolve(scope, agency)) {
    const button = h('button', {
      type: 'button',
      class: 'button button-secondary',
      onclick: async () => {
        button.disabled = true;
        try {
          await api(`/api/platform/agencies/${encodeURIComponent(agency.agencyId)}/unresolved-scopes/${encodeURIComponent(scope.reviewId)}/resolve`, {
            method: 'POST', body: {},
          });
          await onChanged();
        } catch (error) {
          status.replaceChildren(notice(error.message || 'The scope review could not be resolved.'));
        } finally {
          button.disabled = false;
        }
      },
    }, 'Resolve review');
    item.append(h('p', { class: 'owner-section-copy' }, 'A matching recorded program relationship and jurisdiction scope are now on this agency record.'),
      h('div', { class: 'owner-form-actions' }, button));
  }
  return item;
}

function agencyRecord(agency, catalog, onChanged, openAgencyIds) {
  const details = h('details', {
    class: 'owner-agency-record',
    ...(openAgencyIds.has(agency.agencyId) ? { open: true } : {}),
    ontoggle: () => {
      if (details.open) openAgencyIds.add(agency.agencyId);
      else openAgencyIds.delete(agency.agencyId);
    },
  });
  details.append(h('summary', { class: 'owner-agency-summary' },
    h('span', { class: 'owner-agency-summary-name' }, text(agency.displayName, agency.legalName)),
    h('span', { class: `owner-agency-status ${agency.status === 'recorded' ? 'is-recorded' : 'is-retired'}` },
      agency.status === 'recorded' ? 'Recorded identity' : 'Retired identity')));

  const status = h('div', { class: 'owner-form-status', role: 'status', 'aria-live': 'polite' });
  const identity = agency.identityEvidence || {};
  const service = agency.localService;
  const recordPath = `/api/platform/agencies/${encodeURIComponent(agency.agencyId)}`;
  const identitySection = h('section', { class: 'owner-agency-subsection', 'aria-label': 'Agency identity evidence' },
    h('h4', {}, 'Agency identity'),
    h('p', { class: 'owner-agency-identity' }, text(agency.legalName)),
    h('dl', { class: 'owner-agency-evidence' },
      h('div', {}, h('dt', {}, 'Citation'), h('dd', {}, text(identity.citation))),
      h('div', {}, h('dt', {}, 'Source'), h('dd', {}, sourceLink(identity.sourceUrl))),
      h('div', {}, h('dt', {}, 'Checked'), h('dd', {}, text(identity.checkedOn))),
      h('div', {}, h('dt', {}, 'Exact source excerpt'), h('dd', {}, text(identity.quote)))));

  const relations = h('div', { class: 'owner-agency-relationships' },
    relationshipPanel('Program and agency roles', agency.programRelationships || [], (record) => evidenceListItem(
      record,
      record.agencyRole.replaceAll('_', ' '),
      agency,
      {
        retirePath: `${recordPath}/program-relationships/${encodeURIComponent(record.relationshipId)}/retire`,
        onChanged,
        status,
      },
    ), 'No source-backed program roles have been recorded.'),
    relationshipPanel('Jurisdiction scope', agency.jurisdictionAuthorities || [], (record) => evidenceListItem(
      record, 'Jurisdiction authority', agency,
      {
        retirePath: `${recordPath}/jurisdiction-authorities/${encodeURIComponent(record.authorityId)}/retire`,
        onChanged,
        status,
      },
    ), 'No source-backed jurisdiction scopes have been recorded.'),
    relationshipPanel('Rule-source attribution', agency.ruleAttributions || [], (record) => evidenceListItem(
      record, `${record.agencyRole.replaceAll('_', ' ')} · ${text(record.ruleId)}`, agency,
      {
        retirePath: `${recordPath}/rule-attributions/${encodeURIComponent(record.attributionId)}/retire`,
        onChanged,
        status,
      },
    ), 'No rule-source attribution has been recorded. Rules remain in their existing shared release.'),
    relationshipPanel('Unresolved program scope', (agency.unresolvedScopes || []).filter((item) => item.status === 'unresolved'),
      (record) => unresolvedListItem(record, agency, onChanged, status),
      'No unresolved program scopes are recorded.'));

  const serviceForm = relationshipForm({
    title: 'Local agency service configuration',
    submitLabel: service ? 'Save service configuration' : 'Attach local service',
    controls: [
      labelledField('Service route key', inputControl({
        id: `agency-service-key-${agency.agencyId}`,
        required: true,
        maxLength: 80,
        value: service?.serviceKey || '',
      }), 'Lowercase letters, numbers, and hyphens; the key is stored in the database.', `agency-service-key-${agency.agencyId}`),
      labelledField('Service name', inputControl({
        id: `agency-service-name-${agency.agencyId}`,
        required: true,
        maxLength: 160,
        value: service?.serviceName || '',
      }), 'Describe the local information service, not an application workflow.', `agency-service-name-${agency.agencyId}`),
      labelledField('Availability', selectControl(
        `agency-service-status-${agency.agencyId}`,
        ['configured', 'unavailable'],
        'Choose availability',
        service?.status || '',
      ), 'Unavailable services do not have a public route.', `agency-service-status-${agency.agencyId}`),
    ],
    getValues: () => ({
      serviceKey: document.getElementById(`agency-service-key-${agency.agencyId}`).value,
      serviceName: document.getElementById(`agency-service-name-${agency.agencyId}`).value,
      status: document.getElementById(`agency-service-status-${agency.agencyId}`).value,
    }),
    onSubmit: async (values) => {
      await api(`${recordPath}/service`, { method: 'PUT', body: values });
      await onChanged();
    },
  });

  const forms = h('div', { class: 'owner-agency-controls' });
  if (agency.status === 'recorded') {
    const addProgram = scopeControls(catalog, 'program-role', { includeRole: true });
    const addProgramEvidence = evidenceControls('program-role');
    const addProgramDetails = h('details', { class: 'owner-agency-add-relationship' },
      h('summary', {}, 'Add program role'),
      h('p', { class: 'owner-section-copy' }, 'Record only a role and scope supported by the cited source.'),
      relationshipForm({
        title: 'Program relationship',
        submitLabel: 'Record program role',
        controls: [...addProgram.controls, ...addProgramEvidence.controls],
        getValues: () => ({ ...addProgram.values(), ...addProgramEvidence.values() }),
        onSubmit: async (values) => {
          await api(`${recordPath}/program-relationships`, { method: 'POST', body: values });
          await onChanged();
        },
      }));

    const addAuthority = scopeControls(catalog, 'jurisdiction', { optionalProgram: true });
    const authorityScope = selectControl(
      `jurisdiction-scope-${++fieldSequence}`,
      catalog.authorityScopes,
      'Choose geographic scope',
    );
    const authorityEvidence = evidenceControls('jurisdiction');
    const authorityControls = [
      ...addAuthority.controls,
      labelledField('Geographic scope', authorityScope, 'Choose only a scope supported by the source.', authorityScope.id),
      ...authorityEvidence.controls,
    ];
    const addJurisdictionDetails = h('details', { class: 'owner-agency-add-relationship' },
      h('summary', {}, 'Add jurisdiction scope'),
      relationshipForm({
        title: 'Jurisdiction scope',
        submitLabel: 'Record jurisdiction scope',
        controls: authorityControls,
        getValues: () => ({ ...addAuthority.values(), scope: authorityScope.value, ...authorityEvidence.values() }),
        onSubmit: async (values) => {
          await api(`${recordPath}/jurisdiction-authorities`, { method: 'POST', body: values });
          await onChanged();
        },
      }));

    const addRule = scopeControls(catalog, 'rule-attribution', { includeRole: true, roles: catalog.ruleRoles });
    const ruleId = inputControl({ id: `rule-id-${++fieldSequence}`, required: true, maxLength: 200 });
    const ruleEvidence = evidenceControls('rule-attribution');
    const ruleControls = [
      labelledField('Installed rule identifier', ruleId, 'Use the exact identifier from the shared rule release.', ruleId.id),
      ...addRule.controls,
      ...ruleEvidence.controls,
    ];
    const addRuleDetails = h('details', { class: 'owner-agency-add-relationship' },
      h('summary', {}, 'Add rule-source attribution'),
      h('p', { class: 'owner-section-copy' }, 'This links the agency to a specific installed rule only when the cited source establishes that role.'),
      relationshipForm({
        title: 'Rule-source attribution',
        submitLabel: 'Record rule attribution',
        controls: ruleControls,
        getValues: () => ({
          ruleId: ruleId.value,
          ...addRule.values(),
          ...ruleEvidence.values(),
        }),
        onSubmit: async (values) => {
          await api(`${recordPath}/rule-attributions`, { method: 'POST', body: values });
          await onChanged();
        },
      }));

    const addUnresolved = scopeControls(catalog, 'unresolved-scope');
    const reviewEvidence = evidenceControls('unresolved-scope');
    const reason = h('textarea', {
      class: 'input input-wide',
      id: `unresolved-reason-${++fieldSequence}`,
      rows: '3',
      maxlength: '2000',
      required: true,
    });
    const addUnresolvedDetails = h('details', { class: 'owner-agency-add-relationship' },
      h('summary', {}, 'Record unresolved scope'),
      relationshipForm({
        title: 'Unresolved program scope',
        submitLabel: 'Record unresolved scope',
        controls: [
          ...addUnresolved.controls,
          ...reviewEvidence.controls,
          labelledField('What the source does not establish', reason, 'Keep the uncertainty specific.', reason.id),
        ],
        getValues: () => ({ ...addUnresolved.values(), ...reviewEvidence.values(), reason: reason.value }),
        onSubmit: async (values) => {
          await api(`${recordPath}/unresolved-scopes`, { method: 'POST', body: values });
          await onChanged();
        },
      }));
    forms.append(addProgramDetails, addJurisdictionDetails, addRuleDetails, addUnresolvedDetails);

    const retire = h('button', {
      type: 'button',
      class: 'button button-secondary',
      onclick: async () => {
        if (!window.confirm('Retire this agency record and disable its local service route?')) return;
        retire.disabled = true;
        try {
          await api(`${recordPath}/retire`, { method: 'POST', body: {} });
          await onChanged();
        } catch (error) {
          status.replaceChildren(notice(error.message || 'The agency record could not be retired.'));
        } finally {
          retire.disabled = false;
        }
      },
    }, 'Retire agency identity');
    forms.append(h('div', { class: 'owner-form-actions' }, retire));
  }

  const serviceSummary = h('section', { class: 'owner-agency-subsection', 'aria-label': 'Local service configuration' },
    h('h4', {}, 'Local service'),
    service
      ? h('p', {}, `${text(service.serviceName)} · ${text(service.status === 'configured' && !service.route ? 'scope unavailable' : service.status)}`,
        service.route ? h('span', {}, ' · ', h('a', { href: service.route }, 'View verified service information')) : null)
      : h('p', {}, 'No local agency service is attached.'),
    agency.status === 'recorded' ? serviceForm : null);

  details.append(h('div', { class: 'owner-agency-record-body' },
    identitySection,
    relations,
    serviceSummary,
    forms,
    status));
  return details;
}

export function agencyRegistrySection() {
  let catalog = null;
  let offset = 0;
  let statusFilter = 'recorded';
  const openAgencyIds = new Set();
  const content = h('div', { class: 'owner-agency-results', 'aria-live': 'polite', 'aria-busy': 'true' });
  const resultStatus = h('p', { class: 'owner-directory-result-count', role: 'status', 'aria-live': 'polite' });
  const count = h('span', { class: 'owner-count', id: 'owner-agency-count' }, 'Loading');
  const search = inputControl({ id: 'owner-agency-search', type: 'search', maxLength: 200 });
  const statusSelect = selectControl('owner-agency-status-filter',
    ['recorded', 'retired', 'all'], 'Select record status', 'recorded');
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
  labelledField('Record status', statusSelect, null, statusSelect.id),
  h('div', { class: 'owner-form-actions' }, h('button', { type: 'submit', class: 'button button-secondary' }, 'Search')));

  const registrationContent = h('div', { class: 'owner-agency-registration-form', role: 'status' },
    'Loading the supported program and jurisdiction codes…');
  const registration = h('details', { class: 'owner-agency-registration' },
    h('summary', {}, 'Record agency identity'),
    h('p', { class: 'owner-section-copy' },
      'Create one agency identity. Add each program role, jurisdiction scope, and service as separate database records. This does not create accounts, applications, or case data.'),
    registrationContent);

  function renderRegistration() {
    const suffix = 'new-agency';
    const legalName = inputControl({ id: `${suffix}-legal-name`, required: true, maxLength: 200 });
    const displayName = inputControl({ id: `${suffix}-display-name`, required: true, maxLength: 120 });
    const identityEvidence = evidenceControls('agency-identity', { includeEffectiveDates: false });
    const status = h('div', { class: 'owner-form-status', role: 'status', 'aria-live': 'polite' });
    const submit = h('button', { type: 'submit', class: 'button' }, 'Record agency identity');
    const form = h('form', {
      class: 'owner-form owner-agency-form',
      onsubmit: async (event) => {
        event.preventDefault();
        status.replaceChildren();
        submit.disabled = true;
        try {
          const evidence = identityEvidence.values();
          await api('/api/platform/agencies', {
            method: 'POST',
            body: {
              legalName: legalName.value,
              displayName: displayName.value,
              identitySourceUrl: evidence.sourceUrl,
              identityCitation: evidence.citation,
              identityQuote: evidence.quote,
              identityCheckedOn: evidence.sourceCheckedOn,
            },
          });
          form.reset();
          status.append(notice('Agency identity recorded.', 'success'));
          offset = 0;
          await loadRecords();
        } catch (error) {
          status.append(notice(error.message || 'The agency identity could not be recorded.'));
        } finally {
          submit.disabled = false;
        }
      },
    },
    h('div', { class: 'owner-agency-form-grid' },
      labelledField('Legal agency name', legalName, 'Use the name stated by the official source.', legalName.id),
      labelledField('Display name', displayName, 'Use a clear name for owners and staff.', displayName.id),
      ...identityEvidence.controls),
    h('div', { class: 'owner-form-actions' }, submit),
    status);
    registrationContent.replaceChildren(form);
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
          ...records.map((agency) => agencyRecord(agency, catalog, loadRecords, openAgencyIds)))
        : h('div', { class: 'owner-empty-agencies' },
          h('strong', {}, search.value.trim() ? 'No matching agency records' : 'No agency records'),
          h('span', {}, search.value.trim()
            ? 'Change the search or record status.'
            : 'Record an agency identity from an official source.')));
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

  statusSelect.addEventListener('change', () => {
    statusFilter = statusSelect.value;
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
          'Agency identity, program role, geographic scope, rule-source attribution, and local service are separate records. Rule definitions remain in their existing shared release.')),
      count),
    registration,
    searchForm,
    resultStatus,
    content,
    pagination);
  loadRecords();
  return section;
}
