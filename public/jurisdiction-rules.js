import { foldRow } from './folds.js';
import { counted } from './program-names.js';
import { api, applyAgencyBranding, dollars, h } from './shared.js';

const date = document.getElementById('application-date');
const context = document.getElementById('rule-context');
const result = document.getElementById('screen-result');
const errorNotice = (error) => {
  if (error.code !== 'jurisdiction_sources_not_configured') return h('p', { class: 'message message-error', role: 'alert' }, error.message);
  // Nothing here can work without a table of limits, so the page says so once and points to one that can.
  document.getElementById('date-form').hidden = true;
  document.getElementById('screen-form').closest('section').hidden = true;
  return h('p', { class: 'message message-info', role: 'status' }, error.message, ' ', h('a', { href: '/programs/' }, 'Find programs'));
};

function renderContext(data) {
  if (!data.snapshot) {
    context.replaceChildren(h('p', { class: 'message message-error', role: 'alert' },
      `No source-checked ${data.stateCode} income limits for ${data.applicationDate}.`));
    return;
  }
  const rule = data.snapshot;
  context.replaceChildren(
    h('h3', {}, `${data.stateCode} income limits`),
    h('p', {}, `From ${rule.tableEffectiveFrom ?? rule.effectiveFrom}${rule.effectiveTo ? ` to ${rule.effectiveTo}` : ''}. Source checked ${rule.reviewedOn}.`),
    h('table', { class: 'jurisdiction-table' },
      h('caption', {}, 'Monthly income before taxes'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Household size'), h('th', { scope: 'col' }, 'Monthly limit'))),
      h('tbody', {}, ...rule.grossMonthlyBySize.map((amount, index) => h('tr', {},
        h('th', { scope: 'row' }, String(index + 1)), h('td', {}, dollars(amount)))))),
    h('div', { class: 'folds' },
      foldRow('Sources', {},
        h('ul', {}, ...[...rule.sources, ...rule.federalSources].map((source) => h('li', {},
          h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, `${source.title} (new tab)`)))),
        h('p', {}, rule.notes),
        rule.effectiveTo ? null : h('p', {}, `The source gives no end date. We use this table only for dates up to ${rule.reviewedOn}, when we last checked it.`)),
      foldRow('What this does not check', {}, h('ul', {}, ...data.limitations.map((text) => h('li', {}, text))))));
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
    result.replaceChildren(h('h3', {}, 'Result'),
      h('p', {}, data.incomeLimit === null ? 'There are no income limits for that date.'
        : `${data.incomeWithinPublishedLimit ? 'Within' : 'Above'} the ${data.stateCode} limit of ${dollars(data.incomeLimit)}.`),
      h('p', {}, 'This checks income only. It does not show that a household qualifies.'),
      data.nextStep ? h('p', { class: 'section-note' }, data.nextStep) : '');
  } catch (error) { result.replaceChildren(errorNotice(error)); }
  finally { button.disabled = false; }
});

try {
  const session = await api('/api/session');
  applyAgencyBranding(session, { pageLabel: 'Dated rules' });
  const network = await api('/api/demo/network');
  document.getElementById('network-list').replaceChildren(
    h('p', { id: 'jurisdiction-count' }, counted(network.agencies.length, 'test profile')),
    h('table', { class: 'jurisdiction-table' },
      h('caption', { class: 'visually-hidden' }, 'Test agencies'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Agency'), h('th', { scope: 'col' }, 'Jurisdiction'))),
      h('tbody', {}, ...network.agencies.map((agency) => h('tr', {},
        h('th', { scope: 'row' }, agency.agencyName), h('td', {}, agency.stateCode ?? 'Unspecified'))))));
  await loadDate(new URLSearchParams(window.location.search).get('date'));
} catch (error) { context.replaceChildren(errorNotice(error)); }
