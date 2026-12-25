import { h, api } from './shared.js';
import { referenceLabel } from './program-reference-coverage.js';
import { groupQueueEntries, openQueueGroups, queueGroup } from './review-queue-groups.js';

const endpoint = '/api/program-reference-suggestions';
const field = (label, control) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
const gapAnchor = '#report-reference-gap';
const scopeFields = ['program', 'key', 'layer', 'jurisdiction', 'basis'];

export function coverageGapReportUrl(issue) {
  const details = new URLSearchParams([...scopeFields, 'policyDate'].map((key) => [key, issue[key]]));
  return `/program-policy.html${gapAnchor}?${details}`;
}

export function mountReferenceSuggestionQueue(queue, { path = endpoint, title = 'Reports awaiting agency review', onReviewed } = {}) {
  let loadVersion = 0;
  const loadQueue = async () => {
    if (!queue) return;
    const version = ++loadVersion;
    queue.hidden = false;
    const openGroups = openQueueGroups(queue);
    const heading = () => h('h3', { tabindex: '-1' }, title);
    queue.replaceChildren(heading(), h('p', { role: 'status' }, 'Loading suggestions…'));
    try {
      const { suggestions } = await api(path);
      if (version !== loadVersion) return;
      const renderItem = (item, showReference = true) => {
          const gap = item.coverageGap;
          const grouped = gap && item.reportCount > 1;
          const status = h('p', { 'aria-live': 'polite' });
          const refreshQueue = async () => {
            await loadQueue();
            queue.querySelector('h3').focus();
          };
          const refresh = h('button', { type: 'button', class: 'button button-secondary', hidden: true,
            onclick: refreshQueue }, 'Refresh review queue');
          const acknowledge = h('button', { type: 'button', class: 'button button-secondary', onclick: async () => {
            acknowledge.disabled = true;
            try {
              await api(`${path}/${encodeURIComponent(item.id)}/review`, {
                method: 'POST', body: gap ? { reportCount: item.reportCount } : {},
              });
              if (gap) onReviewed?.();
              await refreshQueue();
            } catch (error) {
              status.textContent = error.message;
              refresh.hidden = !['reference_coverage_gap_group_changed', 'reference_suggestion_unavailable'].includes(error.code);
              acknowledge.disabled = !refresh.hidden;
              if (!refresh.hidden) refresh.focus();
            }
          } }, grouped ? `Mark ${item.reportCount} reports reviewed` : 'Mark reviewed');
          return h('li', { class: 'pp-inspect-item' },
            gap ? [h('strong', {}, 'Missing published reference'), h('p', {}, referenceLabel(gap)),
              h('p', {}, `Policy date: ${gap.policyDate}`),
              h('p', {}, `${item.reportCount} ${grouped ? 'reports' : 'report'}`)]
              : [showReference ? h('strong', {}, item.referenceId) : null, h('p', {}, item.suggestion), h('p', {}, `Source: ${item.sourceCitation}`)],
            h('p', {}, `${grouped ? 'Last submitted' : 'Submitted'} ${new Date(item.submittedAt).toLocaleString()}`),
            acknowledge, status, refresh);
      };
      const groups = groupQueueEntries(suggestions, (item) => item.correctionGroupKey ?? item.id);
      queue.replaceChildren(heading(),
        h('p', {}, 'Marking reports reviewed records that you read them. It does not update a rule. Suggestions under the same table version are reviewed individually.'),
        suggestions.length ? h('ul', { class: 'pp-inspect-list' }, [...groups].map(([key, items]) => items.length === 1
          ? renderItem(items[0])
          : h('li', { class: 'pp-inspect-item' }, queueGroup(key, `${items[0].referenceId} · ${items.length} correction suggestions`,
            h('ul', { class: 'pp-inspect-list' }, items.map((item) => renderItem(item, false))),
            { open: openGroups.has(key) }))))
          : h('p', { role: 'status' }, 'No suggestions awaiting review.'));
    } catch (error) {
      if (version !== loadVersion) return;
      queue.replaceChildren(heading(), h('p', { role: 'alert' }, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: loadQueue }, 'Retry loading suggestions'));
    }
  };
  loadQueue();
  return loadQueue;
}

const coverageLabels = {
  covered: 'Coverage restored for the reported date',
  uncovered: 'No published reference covers the reported date',
  unverified: 'Coverage could not be verified for the reported date',
};
const timestamp = (value) => h('time', { datetime: value }, new Date(value).toLocaleString());

function mountMyCoverageGapReports(target) {
  const status = h('p', { role: 'status' });
  const feedback = h('div');
  let requestId = 0;
  const refresh = h('button', { type: 'button', class: 'button button-secondary', onclick: () => {
    if (refresh.getAttribute('aria-disabled') !== 'true') loadReports();
  } }, 'Refresh my reports');
  const loadReports = async () => {
    const current = ++requestId;
    refresh.setAttribute('aria-disabled', 'true');
    status.textContent = 'Loading your coverage gap reports…';
    feedback.replaceChildren();
    try {
      const { reports } = await api(`${endpoint}/coverage-gap/mine`);
      if (current !== requestId) return;
      status.textContent = reports.length ? `${reports.length} ${reports.length === 1 ? 'report' : 'reports'}.`
        : 'You haven’t submitted a coverage gap report to this agency.';
      if (reports.length) feedback.append(h('ul', { class: 'pp-inspect-list' }, reports.map((report) =>
        h('li', { class: 'pp-inspect-item' }, h('strong', {}, referenceLabel(report.coverageGap)),
          h('p', {}, 'Policy date: ', h('time', { datetime: report.coverageGap.policyDate }, report.coverageGap.policyDate)),
          h('p', {}, 'Submitted: ', timestamp(report.submittedAt)),
          h('p', {}, h('strong', {}, 'Review: '), report.reviewedAt
            ? ['Read by a reviewer on ', timestamp(report.reviewedAt)] : 'Awaiting acknowledgment'),
          h('p', {}, h('strong', {}, 'Coverage: '), coverageLabels[report.coverageStatus] ?? coverageLabels.unverified)))));
    } catch (error) {
      if (current !== requestId) return;
      status.textContent = '';
      feedback.append(h('p', { role: 'alert' }, 'Your coverage gap reports could not be loaded. ', error.message));
    } finally {
      if (current === requestId) refresh.removeAttribute('aria-disabled');
    }
  };
  target.replaceChildren(refresh, status, feedback);
  loadReports();
  return loadReports;
}

function coverageGapForm(missingScopes, onReported, prefill) {
  if (!missingScopes.length) {
    return h('p', { role: 'status' }, 'No applicable reference scope is entirely missing reviewed versions.');
  }
  const scope = h('select', { id: 'gap-reference-scope', required: true, class: 'input input-wide' },
    h('option', { value: '' }, 'Choose the missing reference scope'),
    missingScopes.map((row, index) => h('option', { value: index }, referenceLabel(row))));
  const date = h('input', { id: 'gap-policy-date', type: 'date', required: true, class: 'input input-wide' });
  const submit = h('button', { type: 'submit', class: 'button button-secondary' }, 'Send coverage gap report');
  const status = h('p', { role: 'status' });
  if (prefill) {
    const index = missingScopes.findIndex((row) => scopeFields.every((key) => row[key] === prefill.get(key)));
    if (index === -1) {
      status.textContent = 'The scope from case detail is no longer available to report here. Check the case again.';
    } else {
      scope.value = String(index);
      date.value = prefill.get('policyDate') ?? '';
    }
  }
  const form = h('form', { class: 'pp-form', onsubmit: async (event) => {
    event.preventDefault();
    const selected = missingScopes[scope.value];
    if (!selected) return;
    submit.disabled = true;
    status.textContent = 'Checking coverage and sending report…';
    try {
      await api(`${endpoint}/coverage-gap`, { method: 'POST', body: { ...selected, policyDate: date.value } });
      form.reset();
      status.textContent = 'Report sent to your agency’s review queue. Matching reports are shown together. No rule changed.';
      onReported();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  } }, h('p', {}, 'If no reviewed version remains for a scope, send only the scope and policy date. This does not link to a case or request publication.'),
  field('Missing reference scope', scope), field('Policy date', date), submit, status);
  return form;
}

export function mountProgramReferenceSuggestions(section, target, queue, history) {
  section.hidden = false;
  const loadMyReports = mountMyCoverageGapReports(history);
  const loadQueue = mountReferenceSuggestionQueue(queue, { onReviewed: loadMyReports });
  const onReported = () => {
    loadMyReports();
    loadQueue();
  };
  const fragment = window.location.hash;
  const prefill = fragment.startsWith(`${gapAnchor}?`) ? new URLSearchParams(fragment.slice(gapAnchor.length + 1)) : null;
  const load = async () => {
    target.replaceChildren(h('p', { role: 'status' }, 'Loading published references…'));
    try {
      const { references, missingScopes } = await api('/api/program-references');
      const gapHeading = h('h3', { id: gapAnchor.slice(1), tabindex: '-1' }, 'Report a missing published reference');
      const gapPanel = h('section', { 'aria-labelledby': gapHeading.id }, gapHeading,
        coverageGapForm(missingScopes, onReported, prefill));
      const correctionPanel = h('section', { 'aria-labelledby': 'reference-correction-heading' },
        h('h3', { id: 'reference-correction-heading' }, 'Suggest a correction to a reviewed table'),
        references.length ? correctionForm(references, loadQueue)
          : h('p', { role: 'status' }, 'There are no published reference tables to attach to a correction.'));
      target.replaceChildren(gapPanel, correctionPanel);
      if (prefill || fragment === gapAnchor) gapHeading.focus();
    } catch (error) {
      target.replaceChildren(h('p', { role: 'alert' }, error.message),
        h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Retry loading published references'));
    }
  };
  load();
}

function correctionForm(references, loadQueue) {
  const reference = h('select', { id: 'suggest-reference', required: true, class: 'input input-wide' },
    h('option', { value: '' }, 'Choose a published reference'),
    references.map((row) => h('option', { value: row.id },
      `${referenceLabel(row)} · ${row.from} through ${row.through}${row.currentness?.reviewMark ? ` · ${row.currentness.reviewMark}` : ''}`)));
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
  } }, field('Published reference', reference), field('Policy source or citation', source),
  field('What should be corrected?', correction), sharedOption, submit, status);
  return form;
}
