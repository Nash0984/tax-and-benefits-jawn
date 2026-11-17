import assert from 'node:assert/strict';
import { startTestServer, TEST_PASSWORD } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';

const app = await startTestServer({ multiAgency: true, clock: () => new Date('2026-11-17T12:00:00Z') });
const browser = await browserDriver();
const { send, evaluate, wait, navigate, responsive } = browser;
const queue = '/api/program-cases/lifecycle-queue';
const change = async (id, value) => {
  await evaluate(`(() => { const el = document.getElementById(${JSON.stringify(id)});
    el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event('change', {bubbles:true})); })()`);
};
const selection = () => evaluate(`Object.fromEntries(['status','due','from','to','sort']
  .map(key => [key, document.getElementById('lifecycle-queue-' + key).value]))`);
const defaults = { status: 'all', due: 'all', from: '', to: '', sort: 'due_asc' };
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
  // Submit the exact dated report so staff can change its status through the real UI.
  const eventPath = `/api/person/program-cases/${view.id}/lifecycle-events/${events[1].id}`;
  const saved = await app.call(eventPath, { method: 'PUT', as: person.cookie, body: {
    version: events[1].version, effectiveOn: '2026-11-01', changeCategory: 'other',
    summary: 'Synthetic change for queue return verification.', facts: {},
  } });
  assert.equal(saved.status, 200, saved.text);
  const submitted = await app.call(`${eventPath}/submit`, { method: 'POST', as: person.cookie,
    body: { version: saved.json.version } });
  assert.equal(submitted.status, 200, submitted.text);
  await change('lifecycle-queue-due', 'past');
  await change('lifecycle-queue-sort', 'due_desc');
  await change('lifecycle-queue-status', 'submitted');
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1 && document.querySelector('.pc-lifecycle-queue-row').textContent.includes('submitted')");
  const filtered = { status: 'submitted', due: 'past', from: '2026-11-01', to: '2026-11-01', sort: 'due_desc' };
  assert.deepEqual(await selection(), filtered);
  const storageBefore = await evaluate('JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])');
  await evaluate("document.querySelector('.pc-lifecycle-queue-row').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait(`!!document.querySelector('[data-lifecycle-event="${events[1].id}"]')`);
  assert.equal(await evaluate("document.activeElement?.closest('[data-lifecycle-event]')?.dataset.lifecycleEvent"), events[1].id);
  assert.equal(await evaluate(`new URL(location.href).searchParams.get('case')`), view.id);
  await evaluate(`(() => {
    const card = document.querySelector('[data-lifecycle-event="${events[1].id}"]');
    card.querySelector('[id$="-in_review"]').value = 'Synthetic staff review started from filtered queue.';
    [...card.querySelectorAll('button')].find(el => el.textContent === 'Start staff review').click();
  })()`);
  await wait(`document.querySelector('[data-lifecycle-event="${events[1].id}"] .pc-pill')?.textContent === 'in review' && document.getElementById('page-status').textContent === 'Renewal or change-report work saved.'`);
  assert.equal((await app.call(`/api/program-cases/${view.id}`)).json.lifecycleEvents.find(item => item.id === events[1].id).status, 'in_review');
  await evaluate("document.getElementById('lifecycle-queue-toggle').click()");
  await wait("!!document.querySelector('.pc-lifecycle-queue .pc-empty')");
  assert.deepEqual(await selection(), filtered);
  assert.equal(await evaluate("document.querySelectorAll('.pc-lifecycle-queue-row').length"), 0, 'fresh submitted results must omit the report now in review');
  await change('lifecycle-queue-status', 'in_review');
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1 && document.querySelector('.pc-lifecycle-queue-row').textContent.includes('in review')");
  assert.equal(await evaluate("document.querySelector('.pc-lifecycle-queue-row').dataset.eventId"), events[1].id);
  await evaluate("window.originalFetch = window.fetch; window.fetch = (url, ...args) => String(url).startsWith('/api/program-cases/lifecycle-queue') ? Promise.resolve(new Response(JSON.stringify({message:'Queue temporarily unavailable'}), {status:503,headers:{'Content-Type':'application/json'}})) : window.originalFetch(url,...args)");
  await evaluate("[...document.querySelectorAll('button')].find(el=>el.textContent==='Refresh reports').click()");
  await wait("[...document.querySelectorAll('button')].some(el=>el.textContent==='Retry queue')");
  await evaluate("window.fetch = window.originalFetch; [...document.querySelectorAll('button')].find(el=>el.textContent==='Retry queue').click()");
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1");
  assert.deepEqual(await selection(), { ...filtered, status: 'in_review' });
  await change('lifecycle-queue-status', 'all');
  await change('lifecycle-queue-due', 'missing');
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1 && document.querySelector('.pc-lifecycle-queue-row').textContent.includes('renewal')");
  await evaluate("document.querySelector('.pc-lifecycle-queue-row').click()");
  await wait(`document.activeElement?.closest('[data-lifecycle-event]')?.dataset.lifecycleEvent === "${events[0].id}"`);
  await evaluate("document.getElementById('lifecycle-queue-toggle').click()");
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1");
  assert.deepEqual(await selection(), { status: 'all', due: 'missing', from: '', to: '', sort: 'due_desc' });
  assert.equal(await evaluate("document.getElementById('lifecycle-queue-from').disabled && document.getElementById('lifecycle-queue-to').disabled"), true);
  assert.equal(await evaluate('JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])'), storageBefore, 'queue controls and rows must not enter browser storage');
  // An independently authenticated agency must not inherit controls or rows.
  const otherHost = 'synthetic-alt.localhost';
  const otherStaff = await app.signIn('tester', TEST_PASSWORD, otherHost);
  assert.equal(otherStaff.status, 200);
  const otherUrl = new URL(app.baseUrl);
  otherUrl.hostname = otherHost;
  await send('Network.setCookie', { name: 'ivs_session', value: otherStaff.cookie.split('=').slice(1).join('='),
    url: otherUrl.origin, httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  await navigate(`${otherUrl.origin}/program-cases.html`);
  await wait("!!document.getElementById('package-choice')");
  assert.equal(await evaluate("document.documentElement.dataset.agencyId"), 'synthetic-alt');
  await evaluate("document.getElementById('lifecycle-queue-toggle').click()");
  await wait("!!document.querySelector('.pc-lifecycle-queue .pc-empty')");
  assert.deepEqual(await selection(), defaults);
  assert.equal(await evaluate("document.querySelectorAll('.pc-lifecycle-queue-row').length"), 0);
  // Returning to the original agency starts a new page-local selection too.
  await navigate(`${app.baseUrl}/program-cases.html`);
  await wait("!!document.getElementById('package-choice')");
  await evaluate("document.getElementById('lifecycle-queue-toggle').click()");
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 2");
  assert.deepEqual(await selection(), defaults);
  await change('lifecycle-queue-status', 'in_review');
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 1");
  await evaluate("document.getElementById('sign-out').click()");
  await wait("location.pathname === '/'");
  const nextStaff = await app.signIn('worker');
  await send('Network.setCookie', { name: 'ivs_session', value: nextStaff.cookie.split('=').slice(1).join('='),
    url: app.baseUrl, httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  await navigate(`${app.baseUrl}/program-cases.html`);
  await wait("!!document.getElementById('package-choice')");
  await evaluate("document.getElementById('lifecycle-queue-toggle').click()");
  await wait("document.querySelectorAll('.pc-lifecycle-queue-row').length === 2");
  assert.deepEqual(await selection(), defaults, 'another staff sign-in must start with default controls');
  await navigate(`${app.baseUrl}/program-cases.html?applicant=1`);
  await wait("!!document.getElementById('person-id')");
  assert.equal(await evaluate("document.getElementById('lifecycle-queue-toggle').hidden"), true);
  assert.equal((await app.call(queue, { as: person.cookie })).status, 401);
  assert.deepEqual(browser.exceptions, []);
  console.log('Renewal queue browser passed: retained status/date/sort controls, exact report review and status change, fresh filtered return, missing-date restoration, empty/error/retry, agency/sign-out resets, storage isolation, keyboard navigation, applicant isolation, labels, focus and 390/768/1280px layouts. Uses isolated synthetic staff authentication, not live Clerk sign-in.');
} finally {
  await browser.close();
  await app.close();
}
