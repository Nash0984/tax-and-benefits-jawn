import { counted } from './program-names.js';
import { api, applyAgencyBranding, dollars, h } from './shared.js';

const date = document.getElementById('application-date');
const context = document.getElementById('rule-context');
const result = document.getElementById('screen-result');
const errorNotice = (error) => h('p', { class: 'message message-error', role: 'alert' }, error.message);

function renderContext(data) {
  if (!data.snapshot) {
    context.replaceChildren(h('p', { class: 'message message-error', role: 'alert' },
      `No source-checked ${data.stateCode} income table is loaded for ${data.applicationDate}. No earlier or future state table is substituted.`));
    return;
  }
  const rule = data.snapshot;
  context.replaceChildren(
    h('h3', {}, `${data.stateCode} · ${rule.id}`),
    h('p', {}, `Table effective from ${rule.tableEffectiveFrom ?? rule.effectiveFrom}${rule.effectiveTo ? ` through ${rule.effectiveTo}` : '; no explicit end date stated'}. Source checked ${rule.reviewedOn}.`),
    !rule.effectiveTo ? h('p', {}, `This snapshot is usable only through the source-check date ${rule.reviewedOn}; that is an evidence boundary, not a legal expiration date.`) : null,
    h('p', { class: 'message', role: 'note' }, 'Source-checked income scope only. No agency legal approval or complete eligibility coverage is claimed.'),
    h('p', {}, rule.notes),
    h('table', { class: 'jurisdiction-table' },
      h('caption', {}, 'Published gross monthly categorical-income screen'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Household size'), h('th', { scope: 'col' }, 'Monthly limit'))),
      h('tbody', {}, ...rule.grossMonthlyBySize.map((amount, index) => h('tr', {},
        h('th', { scope: 'row' }, String(index + 1)), h('td', {}, dollars(amount)))))),
    h('h3', {}, 'Controlling source material and corroboration'),
    h('ul', {}, ...[...rule.sources, ...rule.federalSources].map((source) => h('li', {},
      h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.title)))),
    h('h3', {}, 'Checks this screen does not complete'),
    h('ul', {}, ...data.limitations.map((text) => h('li', {}, text))));
}

async function loadDate(value) {
  result.replaceChildren();
  const data = await api(`/api/agency/jurisdiction-income-rules${value === null ? '' : `?date=${encodeURIComponent(value)}`}`);
  date.value = data.applicationDate;
  renderContext(data);
}

document.getElementById('date-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try { await loadDate(date.value); } catch (error) { context.replaceChildren(errorNotice(error)); }
});
document.getElementById('screen-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!date.reportValidity()) return;
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  try {
    const data = await api('/api/agency/jurisdiction-income-screen', { method: 'POST', body: {
      applicationDate: date.value, householdSize: Number(document.getElementById('household-size').value),
      grossMonthlyIncome: Number(document.getElementById('gross-income').value),
      serviceAuthorized: document.getElementById('service-authorized').checked,
      exceptionsCleared: document.getElementById('exceptions-cleared').checked,
    } });
    renderContext(data);
    result.replaceChildren(h('h3', {}, 'Income screen result'),
      h('p', {}, data.incomeLimit === null ? 'No dated state table is available; no result was substituted.'
        : `${data.incomeWithinPublishedLimit ? 'Within' : 'Above'} the published ${data.stateCode} income limit of ${dollars(data.incomeLimit)}.`),
      h('p', {}, `Categorical eligibility established: No. Review flags satisfied: ${data.reviewFlagsSatisfied ? 'Yes' : 'No'}.`),
      h('p', {}, data.nextStep ?? 'Load the correct dated state source before continuing.'));
  } catch (error) { result.replaceChildren(errorNotice(error)); }
  finally { button.disabled = false; }
});

try {
  const session = await api('/api/session');
  applyAgencyBranding(session, { pageLabel: 'Dated rules' });
  const network = await api('/api/demo/network');
  document.getElementById('network-list').replaceChildren(
    h('p', { id: 'jurisdiction-count' }, `${counted(network.agencies.length, 'test profile')} available to compare.`),
    h('table', { class: 'jurisdiction-table' },
      h('caption', {}, 'Test agency profiles'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Agency'), h('th', { scope: 'col' }, 'Jurisdiction'))),
      h('tbody', {}, ...network.agencies.map((agency) => h('tr', {},
        h('th', { scope: 'row' }, agency.agencyName), h('td', {}, agency.stateCode ?? 'Unspecified'))))));
  await loadDate(new URLSearchParams(window.location.search).get('date'));
} catch (error) { context.replaceChildren(errorNotice(error)); }
