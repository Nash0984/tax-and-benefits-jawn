// The rules page. Each form calls one cited-rules tool over HTTP and shows the answer with its citations.
// A citation marked "not yet verified" is shown that way and never hidden.
import { h, api, applyAgencyBranding, dollars } from './shared.js';

// SNAP limits, allotments and agency choices differ by jurisdiction, so every calculation sends one. An agency page
// answers for its own jurisdiction; a page with none asks the visitor to choose.
const JURISDICTIONS = ['AL', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN',
  'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'];
let chosenJurisdiction = '';
const JURISDICTION_TOOLS = new Set(['snap_limits', 'snap_benefit', 'abawd_status']);
const callTool = (name, body) => {
  if (JURISDICTION_TOOLS.has(name) && !chosenJurisdiction) return Promise.reject(new Error('Choose a jurisdiction first.'));
  return api(`/api/rules/tools/${name}`, { method: 'POST', body: JURISDICTION_TOOLS.has(name) ? { ...body, jurisdiction: chosenJurisdiction } : body });
};

function chipFor(verified) {
  return verified ? h('span', { class: 'chip chip-done' }, 'citation verified') : h('span', { class: 'chip chip-check' }, 'not yet verified');
}

function citationList(citations) {
  if (!citations || citations.length === 0) return null;
  return h('details', { class: 'disclosure' }, h('summary', {}, `Citations (${citations.length})`),
    h('ul', { class: 'history' }, citations.map((c) => h('li', {}, h('span', {}, c.item ?? c.citation), c.item ? h('span', { class: 'step-cite' }, c.citation) : null, c.verified === undefined ? null : chipFor(c.verified)))));
}

const row = (label, value) => h('div', { class: 'box-row' }, h('span', { class: 'label' }, label), h('span', { class: 'value' }, value));

function field(id, label, input, hint) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

const numberInput = (id, value = '', props = {}) => h('input', { class: 'input', id, name: id, type: 'number', min: 0, step: 1, inputmode: 'numeric', value, ...props });

function panel(title, note, form, resultBox) {
  return h('section', { class: 'section' }, h('h2', {}, title), h('p', { class: 'section-note' }, note), form, resultBox);
}

function showError(box, error) {
  box.replaceChildren(h('div', { class: 'message message-error', role: 'alert' }, h('strong', {}, 'No answer'), h('p', {}, error.message)));
}

function wire(form, box, build) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    box.replaceChildren(h('p', { class: 'section-note', role: 'status' }, 'Looking up the rule...'));
    try {
      box.replaceChildren(...(await build(new FormData(form))));
    } catch (error) {
      showError(box, error);
    }
  });
}

const optionalWhole = (data, name) => (data.get(name) === '' || data.get(name) === null ? undefined : Number(data.get(name)));
const compact = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));

const session = await api('/api/session');
applyAgencyBranding(session, { pageLabel: 'Cited rules' });
chosenJurisdiction = session.stateCode ?? '';

function jurisdictionPanel() {
  if (session.stateCode) {
    return h('p', { class: 'section-note' }, `Answers are for ${session.stateCode}, this agency's jurisdiction. Alaska, Hawaii, Guam and the U.S. Virgin Islands have their own tables, which are not loaded yet.`);
  }
  const select = h('select', { class: 'input', id: 'jurisdiction', name: 'jurisdiction', required: true },
    h('option', { value: '' }, 'Choose a jurisdiction'), ...JURISDICTIONS.map((code) => h('option', { value: code }, code)));
  select.addEventListener('change', () => { chosenJurisdiction = select.value; });
  return h('section', { class: 'section' }, h('h2', {}, 'Jurisdiction'),
    h('p', { class: 'section-note' }, 'The 48 states and the District of Columbia are covered. Alaska, Hawaii, Guam and the U.S. Virgin Islands have their own tables, which are not loaded yet.'),
    field('jurisdiction', 'State or District of Columbia', select));
}

function limitsPanel() {
  const box = h('div', { 'aria-live': 'polite' });
  const form = h('form', { class: 'form-grid' },
    field('limits-size', 'Household size', numberInput('householdSize', 1, { min: 1, required: true, id: 'limits-size' })),
    field('limits-date', 'Date', h('input', { class: 'input', id: 'limits-date', name: 'date', type: 'date' }), 'Leave blank for today.'),
    h('div', { class: 'button-row' }, h('button', { class: 'button', type: 'submit' }, 'Look up limits')));
  wire(form, box, async (data) => {
    const result = await callTool('snap_limits', compact({ householdSize: Number(data.get('householdSize')), date: data.get('date') || undefined }));
    return [
      h('div', { class: 'box' },
        h('div', { class: 'box-title' }, h('strong', {}, `Household of ${result.householdSize} on ${result.date}`), h('span', {}, `Rule set ${result.ruleSetId}, ${result.area}`)),
        row('Gross monthly income limit', dollars(result.grossMonthlyIncomeLimit)),
        row('Net monthly income limit', dollars(result.netMonthlyIncomeLimit)),
        row('Maximum monthly allotment', dollars(result.maximumAllotment)),
        row('Standard deduction', dollars(result.standardDeduction))),
      citationList(result.citations.map((c) => ({ item: c.item, citation: c.citation }))),
    ];
  });
  return panel('Income limits', 'Limits and maximum allotment for a household size on a date.', form, box);
}

function benefitPanel() {
  const box = h('div', { 'aria-live': 'polite' });
  const money = (name, label) => field(`b-${name}`, label, numberInput(name, '', { id: `b-${name}` }), 'Dollars a month. Blank means 0.');
  const toggle = (name, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', name }), label);
  const form = h('form', { class: 'disclosure-body' },
    h('div', { class: 'form-grid' },
      field('b-size', 'Household size', numberInput('householdSize', 1, { id: 'b-size', min: 1, required: true })),
      field('b-date', 'Date', h('input', { class: 'input', id: 'b-date', name: 'date', type: 'date' }), 'Blank means today.'),
      money('earnedIncome', 'Earned income'), money('unearnedIncome', 'Unearned income'), money('dependentCare', 'Dependent care'),
      money('medicalExpenses', 'Medical expenses'), money('shelterCosts', 'Shelter costs')),
    h('div', { class: 'toggle-row' }, toggle('hasElderlyOrDisabledMember', 'Elderly or disabled member'), toggle('categoricallyEligible', 'Categorically eligible'), toggle('initialMonth', 'First month of benefits')),
    h('div', { class: 'button-row' }, h('button', { class: 'button', type: 'submit' }, 'Work out the benefit')));
  wire(form, box, async (data) => {
    const body = compact({
      householdSize: Number(data.get('householdSize')),
      date: data.get('date') || undefined,
      ...Object.fromEntries(['earnedIncome', 'unearnedIncome', 'dependentCare', 'medicalExpenses', 'shelterCosts'].map((name) => [name, optionalWhole(data, name)])),
      ...Object.fromEntries(['hasElderlyOrDisabledMember', 'categoricallyEligible', 'initialMonth'].map((name) => [name, data.get(name) === 'on'])),
    });
    const result = await callTool('snap_benefit', body);
    return [
      h('div', { class: 'message message-info' }, h('strong', {}, `Monthly benefit: ${dollars(result.benefit)} (${result.outcome})`), result.reason ? h('p', {}, result.reason) : null,
        result.assumptions.length > 0 ? h('p', {}, `Assumed: ${result.assumptions.join('; ')}.`) : null),
      h('div', { class: 'steps' }, result.steps.map((step) => h('details', { class: 'step' },
        h('summary', {}, h('span', { class: 'step-number' }, step.number), h('span', { class: 'step-title' }, step.title), h('span', { class: 'step-result' }, String(step.result))),
        h('div', { class: 'step-body' }, h('span', {}, step.calculation), h('span', {}, `Rule: ${step.rule}`), h('span', { class: 'step-cite' }, step.cite))))),
    ];
  });
  return panel('SNAP benefit', 'Every calculation step with its rule and regulation citation.', form, box);
}

const STATUS_LABEL = { met: 'Met the hours', short: 'Short of the hours', exempt: 'Exempt', not_subject: 'Not subject to the limit', unknown: 'Unknown' };
const STATUS_CHIP = { met: 'chip-done', short: 'chip-check', exempt: 'chip-ready', not_subject: 'chip-waiting', unknown: 'chip-waiting' };

function abawdStatusPanel() {
  const box = h('div', { 'aria-live': 'polite' });
  const rows = h('div', { class: 'month-rows' });
  let counter = 0;
  function addRow(month = '', hours = '', exemptions = '') {
    counter += 1;
    const n = counter;
    const line = h('div', { class: 'month-row' },
      field(`m-${n}`, 'Month', h('input', { class: 'input', id: `m-${n}`, name: 'month', type: 'month', value: month, required: true })),
      field(`h-${n}`, 'Hours', numberInput('hours', hours, { id: `h-${n}`, max: 744 })),
      field(`e-${n}`, 'Exemption codes', h('input', { class: 'input', id: `e-${n}`, name: 'exemptions', type: 'text', value: exemptions, placeholder: 'pregnant, indian' }), 'Comma separated.'),
      h('button', { class: 'button button-link', type: 'button', onClick: () => line.remove() }, 'Remove'));
    rows.append(line);
  }
  addRow('2026-01', 20);
  addRow('2026-02', 80);
  const form = h('form', { class: 'disclosure-body' },
    field('s-age', 'Age', numberInput('age', '', { id: 's-age', max: 120 }), 'Optional. Outside 18 to 64 the person is not subject to the time limit.'),
    rows,
    h('div', { class: 'button-row' },
      h('button', { class: 'button button-secondary', type: 'button', onClick: () => addRow() }, 'Add a month'),
      h('button', { class: 'button', type: 'submit' }, 'Check the months')));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    box.replaceChildren(h('p', { class: 'section-note', role: 'status' }, 'Checking...'));
    try {
      const months = [...rows.children].map((line) => {
        const get = (name) => line.querySelector(`[name="${name}"]`).value.trim();
        return compact({
          month: get('month'),
          hours: get('hours') === '' ? undefined : Number(get('hours')),
          exemptions: get('exemptions') === '' ? undefined : get('exemptions').split(',').map((code) => code.trim()).filter(Boolean),
        });
      });
      const age = form.querySelector('[name="age"]').value;
      const result = await callTool('abawd_status', compact({ months, age: age === '' ? undefined : Number(age) }));
      box.replaceChildren(
        h('div', { class: 'message message-info' }, h('strong', {}, `${result.shortMonths} short ${result.shortMonths === 1 ? 'month' : 'months'} of ${result.countableMonthsAllowed} countable months allowed in ${result.periodMonths}`),
          ...result.notes.map((note) => h('p', {}, note))),
        h('div', { class: 'box' }, result.months.map((item) => h('div', { class: 'box-row' },
          h('span', { class: 'label' }, item.month),
          h('span', { class: 'value' }, h('span', { class: `chip ${STATUS_CHIP[item.status]}` }, STATUS_LABEL[item.status]),
            ` ${item.status === 'exempt' ? item.exemptions.map((x) => x.code).join(', ') : item.status === 'not_subject' || item.status === 'unknown' ? item.reason : item.metBy === 'workfare' ? 'workfare' : `${item.hours} of ${item.hoursRequired} hours`}`)))),
        citationList(result.citations));
    } catch (error) {
      showError(box, error);
    }
  });
  return panel('ABAWD month check', 'Hours and exemptions in, status by month out. It does not decide whether the person received SNAP that month. The state decides that from the case file.', form, box);
}

function rulesInForcePanel() {
  const box = h('div', { 'aria-live': 'polite' });
  const button = h('button', { class: 'button button-secondary', type: 'button' }, 'Show the rules and what is still unverified');
  button.addEventListener('click', async () => {
    try {
      const rules = await callTool('abawd_rules', {});
      const unverified = rules.citations.filter((c) => c.verified === false);
      box.replaceChildren(
        unverified.length > 0 ? h('div', { class: 'message message-warning' }, h('strong', {}, `${unverified.length} ${unverified.length === 1 ? 'citation is' : 'citations are'} not yet verified`), h('p', {}, unverified.map((c) => c.item).join(', '))) : null,
        h('div', { class: 'box' }, Object.entries(rules.figures).map(([name, f]) => row(name, h('span', {}, typeof f.value === 'object' ? `${f.value.min} to ${f.value.max}` : String(f.value), ' ', chipFor(f.verified))))),
        h('h3', {}, 'Exemptions'),
        h('div', { class: 'box' }, (rules.exemptions ?? []).map((e) => row(e.label, h('span', {}, e.code, ' ', chipFor(e.verified))))),
        h('h3', {}, 'Removed by Pub. L. 119-21'),
        h('div', { class: 'box' }, (rules.removedExemptions ?? []).map((e) => row(e.label, h('span', {}, e.removedBy)))),
        citationList(rules.citations));
    } catch (error) {
      showError(box, error);
    }
  });
  return panel('Rules in force', 'The time-limit rules after Pub. L. 119-21. Open items from the research are shown, not hidden: the age maximum (statute "over 65" against FNS 18 to 64), state implementation dates, and the Indian definitions.', h('div', { class: 'button-row' }, button), box);
}

const agencySession = await api('/api/session');
applyAgencyBranding(agencySession, { pageLabel: 'Cited rules' });
document.getElementById('panels').append(jurisdictionPanel(), limitsPanel(), benefitPanel(), abawdStatusPanel(), rulesInForcePanel());
