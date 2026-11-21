import assert from 'node:assert/strict';
import { browserDriver } from './browser/driver.js';
import { startTestServer } from '../tests/helpers/startTestServer.js';

const app = await startTestServer({ clock: () => new Date('2026-11-21T16:00:00Z') });
let browser;
try {
  browser = await browserDriver();
  const { send, evaluate, wait, navigate, responsive } = browser;
  const pkg = (await app.call('/api/program-cases/catalog')).json.packages.find((item) => item.programCode === 'nm_medicaid');
  const request = async (path, method, body, cookie, status = 200) => {
    const response = await app.call(path, { method, body, ...(cookie ? { as: cookie } : {}) });
    assert.equal(response.status, status, `Request failed: ${method} ${path}`);
    return response.json;
  };
  const staff = await app.signIn('tester');
  const view = await request('/api/program-cases', 'POST', { packageId: pkg.id, policyDate: '2026-11-20' }, staff.cookie, 201);
  const staffCase = `/api/program-cases/${view.id}`;
  const residentCase = `/api/person/program-cases/${view.id}`;
  const issued = await request(`${staffCase}/access-code`, 'POST', {}, staff.cookie, 201);
  const person = await app.personSignIn(issued.personId, issued.code);
  assert.equal(person.status, 200);
  const events = [];
  for (const dated of [false, true]) {
    if (dated) await request('/api/admin/program-lifecycle-deadlines', 'POST', {
      packageId: pkg.id, eventType: 'renewal', expectedRevision: 0, effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31',
      dueOn: '2026-12-15', citation: 'Synthetic program due date', sourceUrl: 'https://example.gov/renewals',
      sourceExcerpt: 'This is a synthetic source for the browser test only.',
    }, staff.cookie, 201);
    const draft = await request(`${residentCase}/lifecycle-events`, 'POST', { eventType: 'renewal' }, person.cookie, 201);
    const path = `${residentCase}/lifecycle-events/${draft.id}`;
    const saved = await request(path, 'PUT', {
      version: draft.version, effectiveOn: '2026-11-20', summary: dated ? 'Dated draft' : 'Undated draft', facts: {},
    }, person.cookie);
    events.push(await request(`${path}/submit`, 'POST', { version: saved.version }, person.cookie));
  }
  const [undated, dated] = events;
  const internal = 'Private synthetic review note: verify the source separately.';
  const instructions = 'Enter the corrected monthly income. Use the synthetic amount shown on the <sample> record.';
  await request(`${staffCase}/lifecycle-events/${undated.id}/status`, 'POST', {
    version: undated.version, status: 'needs_information', note: internal,
    residentInstructions: 'Confirm the current household information in the undated renewal.',
  }, staff.cookie);
  await send('Network.setCookie', { name: 'ivs_session', value: staff.cookie.split('=').slice(1).join('='),
    url: app.baseUrl, httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  await navigate(`${app.baseUrl}/program-cases.html?case=${view.id}`);
  const field = (id) => `document.getElementById(${JSON.stringify(id)})`;
  const set = (id, value) => evaluate(`${field(id)}.value=${JSON.stringify(value)}`);
  const instructionField = field(`lifecycle-instructions-${dated.id}`);
  await wait(instructionField);
  await set(`lifecycle-note-${dated.id}-needs_information`, internal);
  await evaluate(`${instructionField}.form.requestSubmit()`);
  assert.equal(await evaluate(`${instructionField}.validity.valueMissing`), true);
  await set(`lifecycle-instructions-${dated.id}`, instructions);
  await evaluate(`${instructionField}.form.requestSubmit()`);
  await wait(`document.querySelector('[data-lifecycle-event="${dated.id}"] .pc-pill').textContent === 'needs information'`);
  await responsive('Staff renewal correction controls');

  const newCode = await request(`${staffCase}/access-code`, 'POST', {}, staff.cookie, 201);
  await send('Network.deleteCookies', { name: 'ivs_session', url: app.baseUrl });
  await navigate(`${app.baseUrl}/program-cases.html?applicant=1`);
  await wait(field('person-id'));
  await set('person-id', newCode.personId);
  await set('person-code', newCode.code);
  await evaluate(`${field('person-code')}.form.requestSubmit()`);
  await wait("document.querySelector('.pc-case-item')?.textContent.includes('2 reports need more information')");
  await evaluate("document.querySelector('.pc-case-item').click()");
  const correction = (event) => `${field(`renewal-request-${event.id}`)}?.closest('section')`;
  await wait(correction(dated));
  assert.equal(await evaluate(`${correction(dated)}.querySelector('.pc-renewal-instructions').textContent`), instructions);
  assert.equal(await evaluate(`${correction(dated)}.querySelector('sample')`), null);
  assert.match(await evaluate(`${correction(dated)}.textContent`), /Recorded renewal due date: December 15, 2026/);
  assert.doesNotMatch(await evaluate(`${correction(undated)}.textContent`), /due date:|December 15/);
  assert.ok(!(await evaluate('document.body.textContent')).includes(internal));
  await responsive('Resident renewal correction');

  const activate = async (href, within = '') => {
    await evaluate(`document.querySelector(${JSON.stringify(`${within}a[href="${href}"]`)}).focus()`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wait(`document.activeElement.id === ${JSON.stringify(href.slice(1))}`);
  };
  await activate(`#renewal-request-${dated.id}`);
  await activate(`#renewal-draft-${dated.id}`);
  await activate(`#renewal-request-${dated.id}`, '.pc-renewal-form ');
  await activate(`#renewal-draft-${dated.id}`);
  await send('Page.reload');
  await wait(`document.activeElement.id === ${JSON.stringify(`renewal-draft-${dated.id}`)}`);
  await set(`renewal-summary-${dated.id}`, 'Corrected the dated synthetic renewal.');
  await evaluate(`[...${field(`renewal-summary-${dated.id}`)}.form.querySelectorAll('button')]
    .find((button) => button.textContent === 'Send back for staff review').click()`);
  await wait(`!${field(`renewal-request-${dated.id}`)} && ${field(`renewal-request-${undated.id}`)}`);
  const result = await request(staffCase, 'GET', undefined, staff.cookie);
  assert.equal(result.lifecycleEvents.find((event) => event.id === dated.id).status, 'submitted');
  assert.equal(result.lifecycleEvents.find((event) => event.id === dated.id).summary, 'Corrected the dated synthetic renewal.');
  assert.equal(result.lifecycleEvents.find((event) => event.id === undated.id).status, 'needs_information');
  assert.deepEqual(browser.exceptions, []);
  console.log('Renewal correction browser passed: private staff note, source-backed versus missing date, access-code sign-in, exact draft and resubmission, keyboard focus, labels, and 390/768/1280px layouts. Staff uses the isolated test gateway, not live Clerk.');
} finally {
  await browser?.close();
  await app.close();
}
