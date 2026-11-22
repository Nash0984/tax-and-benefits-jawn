import assert from 'node:assert/strict';
import { browserDriver } from './browser/driver.js';
import { seedPartnerEvaluation } from '../tests/helpers/partnerEvaluationFixture.js';
import { startTestServer, TEST_PASSWORD } from '../tests/helpers/startTestServer.js';

const app = await startTestServer();
let browser;
try {
  const fixture = await seedPartnerEvaluation(app);
  await fixture.submit('synthetic-hours-approved', 61);
  assert.equal((await fixture.approve('synthetic-hours-approved')).status, 200);
  await fixture.submit('synthetic-hours-pending', 40);
  const evaluated = await app.call(fixture.path, { method: 'POST', body: { month: '2026-11' } });
  assert.equal(evaluated.status, 201, evaluated.text);
  browser = await browserDriver();
  const { evaluate, wait, send, navigate } = browser;
  await navigate(`${app.baseUrl}/signin.html`);
  await wait("document.querySelector('#username')");
  await evaluate(`document.querySelector('#username').value = 'worker';
    document.querySelector('#password').value = ${JSON.stringify(TEST_PASSWORD)};
    document.querySelector('form').requestSubmit();`);
  await wait("location.pathname === '/caseworker.html' || document.querySelector('.queue-row')");
  await navigate(`${app.baseUrl}/review.html`);
  await wait("document.querySelector('#queue-list .queue-row')");
  await evaluate("document.querySelector('#queue-list .queue-row').click()");
  await wait("document.querySelector('.pe-history .pe-proof-button')");
  assert.equal(await evaluate("document.querySelector('.pe-history .pe-proof-button').textContent"), 'View saved evidence');
  await evaluate("document.querySelector('.pe-history .pe-proof-button').click()");
  await wait("document.activeElement.textContent === 'Saved evidence for 2026-11'");
  assert.equal(await evaluate("document.querySelector('.pe-proof details').open"), false);
  assert.match(await evaluate("document.querySelector('.pe-verification').textContent"), /not today’s rules.*won’t change any records or make a benefits decision/);
  const press = async (key, windowsVirtualKeyCode) => {
    const params = { key, code: key, windowsVirtualKeyCode };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...params, ...(key === 'Enter' ? { text: '\r' } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  };
  await press('Tab', 9);
  assert.equal(await evaluate('document.activeElement.textContent'), 'Verify saved result');
  await press('Enter', 13);
  await wait("document.querySelector('.pe-verification-status strong')");
  assert.equal(await evaluate("document.querySelector('.pe-verification-status strong').textContent"), 'Saved result verified');
  assert.match(await evaluate("document.querySelector('.pe-verification-status').textContent"), /does not validate the original proof certificate/);
  assert.equal(await evaluate("document.querySelector('.pe-verification-status').getAttribute('role')"), 'status');
  await evaluate("document.querySelector('.pe-verification-versions summary').click()");
  assert.match(await evaluate("document.querySelector('.pe-verification-versions dl').innerText"), /Original calculation software.*Software used for this check/s);
  await browser.responsive('Partner result verification');

  // Deliberately change an isolated test row; the real endpoint must refuse to verify it.
  app.db.prepare("UPDATE partner_rules_evaluations SET solver_json = json_set(solver_json, '$.model.approved_hours', 62) WHERE id = ?").run(evaluated.json.id);
  await evaluate("document.querySelector('.pe-verification button').click()");
  await wait("document.querySelector('.pe-verification-status strong')?.textContent === 'Saved evidence could not be confirmed'");
  assert.match(await evaluate("document.querySelector('.pe-verification-status').textContent"), /support team.*before relying on it/);
  assert.deepEqual(browser.exceptions, []);
  console.log('Partner result verification passed using a real synthetic staff session, keyboard controls, and phone, tablet, and desktop layouts.');
} finally {
  await browser?.close();
  await app.close();
}
