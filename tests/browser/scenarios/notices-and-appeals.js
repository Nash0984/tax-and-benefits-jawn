// Browser workflow scenario; run through npm run test:browser.
// A reviewer checks each required part of a denial before it can go out. The resident, who had benefits before,
// says whether they should continue during the review, and staff see the answer with the rule that applies.
import assert from 'node:assert/strict';
import { startTestServer } from '../../helpers/startTestServer.js';
import { browserDriver } from '../../../scripts/browser/driver.js';

const app = await startTestServer({ clock: () => new Date() });
const browser = await browserDriver();
const { send, evaluate, wait, navigate, responsive } = browser;
const click = (text) => evaluate(`(() => {const button=[...document.querySelectorAll('button')].find((item)=>item.textContent.trim()===${JSON.stringify(text)});
  if(!button)throw new Error('Missing button: '+${JSON.stringify(text)});button.click();})()`);
const text = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
const set = (id, value) => evaluate(`document.getElementById(${JSON.stringify(id)}).value=${JSON.stringify(value)}`);
const signInAs = async (username) => {
  const { cookie } = await app.signIn(username);
  await send('Network.setCookie', { name: 'ivs_session', value: cookie.split('=').slice(1).join('='), url: app.baseUrl,
    httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
};
const post = async (path, body, method = 'POST') => {
  const response = await app.call(path, { method, body });
  assert.ok([200, 201].includes(response.status), response.text);
  return response.json;
};
const picture = async (name, selector) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate(`document.activeElement?.blur();document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'start'})`);
  await browser.screenshot(name);
};
try {
  const { packages } = (await app.call('/api/program-cases/catalog')).json;
  const selected = packages.find((item) => item.programCode === 'nm_medicaid' && item.current);
  let view = await post('/api/program-cases', { packageId: selected.id, policyDate: '2026-11-10' });
  const path = `/api/program-cases/${view.id}`;
  for (const [income, decision] of [[50000, 'approve'], [200000, 'deny']]) {
    view = await post(`${path}/facts`, { version: view.version, facts: { magiIncome: income, federalPovertyLevel: 100000 } }, 'PUT');
    view = await post(`${path}/evaluate`, { version: view.version });
    view = await post(`${path}/decision`, { version: view.version, decision, manualRulesReviewed: true,
      note: 'Staff reviewed the case facts and the rule check.' });
  }
  const page = `${app.baseUrl}/program-cases.html?case=${view.id}`;

  await signInAs('tester');
  await navigate(page);
  await wait("document.querySelector('.pc-notices details.disclosure')");
  await evaluate("document.querySelectorAll('.pc-notices details').forEach((item) => { item.open = true; })");
  assert.match(await text('.pc-notice-form details'), /What this notice must say.*The specific reasons.*42 CFR 431\.210\(b\)/s);
  await responsive('Notice draft with the parts it must have');
  await picture('notice-draft-parts', '.pc-notice-form');
  await set('notice-title-new', 'Your Medicaid is ending');
  await set('notice-body-new', 'Your income is over the limit for this program.');
  await evaluate("document.querySelector('.pc-notice-form').requestSubmit()");
  await wait("document.querySelector('.pc-notice-card')?.textContent.includes('Your Medicaid is ending')");
  await click('Submit for independent review');
  await wait("document.querySelector('.pc-notice-card')?.textContent.includes('in review')");

  await signInAs('worker');
  await navigate(page);
  await wait("document.querySelector('.pc-notice-card .pc-choice-fields')");
  assert.match(await text('.pc-choice-fields'), /No appeal date is recorded with this denial/);
  await evaluate("document.querySelector('textarea[id^=notice-review-]').value='The reviewer read the whole notice.'");
  const boxes = "document.querySelectorAll('.pc-notice-card .pc-choice-fields input[type=checkbox]')";
  await evaluate(`${boxes}[0].click()`);
  await click('Approve for resident history');
  await wait("document.querySelector('.pc-choice-error')");
  assert.match(await text('.pc-choice-error'), /^1 of \d+ checked\. Check every part before you approve/);
  assert.equal(await evaluate(`document.activeElement === ${boxes}[1]`), true, 'focus moves to the first part not checked');
  await responsive('Notice review with the required parts');
  await picture('notice-review-checklist', '.pc-choice-fields');
  await evaluate(`[...${boxes}].filter((box) => !box.checked).forEach((box) => box.click())`);
  await click('Approve for resident history');
  await wait("document.querySelector('.pc-notice-card')?.textContent.includes('Automatically available in the resident account since')");
  assert.match(await text('.pc-notice-card'), /Required parts the reviewer checked/);

  const access = await post(`${path}/access-code`, {});
  await send('Network.deleteCookies', { name: 'ivs_session', url: app.baseUrl });
  await navigate(`${app.baseUrl}/program-cases.html?applicant=1&case=${view.id}`);
  await wait("document.querySelector('#person-id')");
  await set('person-id', access.personId); await set('person-code', access.code);
  await evaluate("document.querySelector('#person-code').closest('form').requestSubmit()");
  await wait("document.querySelector('.pc-appeal-form .pc-choice-fields')");
  assert.match(await text('.pc-choice-fields legend'), /^Do you want your Medicaid to continue during the review\?$/);
  assert.equal(await evaluate("document.querySelectorAll('.pc-choice-fields input:checked').length"), 0, 'no answer is chosen for the resident');
  await responsive('Request for review with the continued benefits question');
  await picture('appeal-continued-benefits', '.pc-appeal-form');
  await evaluate("document.querySelector('[id^=appeal-statement-]').value='Please check the income used in this decision.'");
  await evaluate("document.querySelector('.pc-choice-fields input[value=yes]').click()");
  await click('Request staff review');
  await wait("document.querySelector('.pc-appeal-card')");
  assert.match(await text('.pc-appeal-card'), /continue during the review\? Yes.*The agency must decide this/s);

  await signInAs('tester');
  await navigate(page);
  await wait("document.querySelector('.pc-appeal-card .message-warning')");
  assert.match(await text('.pc-appeal-card .message-warning'), /Answer: Yes\..*42 CFR 431\.230 and 431\.231.*does not continue, stop or restart benefits/s);
  await responsive('Staff see the continued benefits answer');
  await picture('staff-continued-benefits', '.pc-appeal-card');
  assert.deepEqual(browser.exceptions, []);
} finally {
  await browser.close(); await app.close();
}
