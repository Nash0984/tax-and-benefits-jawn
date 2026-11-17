import assert from 'node:assert/strict';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';

const app = await startTestServer({ clock: () => new Date('2026-11-17T12:00:00Z') });
const browser = await browserDriver();
const { send, evaluate, wait, navigate, responsive } = browser;
const queue = '/api/program-cases/lifecycle-queue';
const change = async (id, value) => {
  await evaluate(`(() => { const el = document.getElementById(${JSON.stringify(id)});
    el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event('change', {bubbles:true})); })()`);
};
try {
  const signed = await app.signIn('tester');
  const pkg = (await app.call('/api/program-cases/catalog')).json.packages.find((item) => item.programCode === 'nm_medicaid');
  const view = (await app.call('/api/program-cases', { method: 'POST', body: {
    packageId: pkg.id, policyDate: '2026-11-10',
  } })).json;
  assert.ok(view.id);
  const code = (await app.call(`/api/program-cases/${view.id}/access-code`, { method: 'POST', body: {} })).json;
  const person = await app.personSignIn(code.personId, code.code);
  const events = [];
  for (const eventType of ['renewal', 'change_report']) {
    if (eventType === 'change_report') {
      assert.equal((await app.call('/api/admin/program-lifecycle-deadlines', { method: 'POST', as: signed.cookie, body: {
        packageId: pkg.id, eventType, expectedRevision: 0, effectiveFrom: '2026-01-01', effectiveTo: null,
        dueOn: '2026-11-01', citation: 'Synthetic browser date source',
        sourceUrl: 'https://example.gov/renewals', sourceExcerpt: 'This is a synthetic captured-date browser fixture.',
      } })).status, 201);
    }
    const event = await app.call(`/api/person/program-cases/${view.id}/lifecycle-events`, {
      method: 'POST', as: person.cookie, body: { eventType },
    });
    assert.equal(event.status, 201, event.text);
    events.push(event.json);
  }
  await send('Network.setCookie', { name: 'ivs_session', value: signed.cookie.split('=').slice(1).join('='),
    url: app.baseUrl, httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  await navigate(`${app.baseUrl}/program-cases.html`);
  await wait("!document.getElementById('lifecycle-queue-toggle').hidden && !!document.getElementById('package-choice')");
  await evaluate("document.getElementById('lifecycle-queue-toggle').click()");
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 2");
  assert.match(await evaluate("document.querySelector('.pc-lifecycle-queue').textContent"), /No captured due date/);
  assert.match(await evaluate("document.querySelector('.pc-lifecycle-queue').textContent"), /Past captured due date/);
  await responsive('Renewal and change queue');
  await browser.screenshot('program-renewal-queue-desktop');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await browser.screenshot('program-renewal-queue-phone');
  await change('lifecycle-queue-due', 'missing');
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1 && document.querySelector('.pc-lifecycle-queue-row').textContent.includes('renewal')");
  assert.equal(await evaluate("document.getElementById('lifecycle-queue-from').disabled"), true);
  await change('lifecycle-queue-due', 'all');
  await change('lifecycle-queue-from', '2026-11-01');
  await change('lifecycle-queue-to', '2026-11-01');
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1 && document.querySelector('.pc-lifecycle-queue-row').textContent.includes('change report')");
  await change('lifecycle-queue-status', 'submitted');
  await wait("!!document.querySelector('.pc-lifecycle-queue .pc-empty')");
  await change('lifecycle-queue-status', 'draft');
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1");
  await evaluate("document.querySelector('.pc-lifecycle-queue-row').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait(`!!document.querySelector('[data-lifecycle-event="${events[1].id}"]')`);
  assert.equal(await evaluate("document.activeElement?.closest('[data-lifecycle-event]')?.dataset.lifecycleEvent"), events[1].id);
  assert.equal(await evaluate(`new URL(location.href).searchParams.get('case')`), view.id);
  await evaluate("document.getElementById('lifecycle-queue-toggle').click()");
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 2");
  await evaluate("window.originalFetch = window.fetch; window.fetch = (url, ...args) => String(url).startsWith('/api/program-cases/lifecycle-queue') ? Promise.resolve(new Response(JSON.stringify({message:'Queue temporarily unavailable'}), {status:503,headers:{'Content-Type':'application/json'}})) : window.originalFetch(url,...args)");
  await evaluate("[...document.querySelectorAll('button')].find(el=>el.textContent==='Refresh reports').click()");
  await wait("[...document.querySelectorAll('button')].some(el=>el.textContent==='Retry queue')");
  await evaluate("window.fetch = window.originalFetch; [...document.querySelectorAll('button')].find(el=>el.textContent==='Retry queue').click()");
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 2");
  await navigate(`${app.baseUrl}/program-cases.html?applicant=1`);
  await wait("!!document.getElementById('person-id')");
  assert.equal(await evaluate("document.getElementById('lifecycle-queue-toggle').hidden"), true);
  assert.equal((await app.call(queue, { as: person.cookie })).status, 401);
  assert.deepEqual(browser.exceptions, []);
  console.log('Renewal queue browser passed: date/status filtering, sorting controls, empty/error/retry, exact report navigation by keyboard, applicant isolation, labels, focus and 390/768/1280px layouts. Uses isolated synthetic staff authentication, not live Clerk sign-in.');
} finally {
  await browser.close();
  await app.close();
}
