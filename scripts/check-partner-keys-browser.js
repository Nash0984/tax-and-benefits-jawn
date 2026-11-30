import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { browserDriver } from './browser/driver.js';
import { startTestServer, TEST_PASSWORD } from '../tests/helpers/startTestServer.js';

const pem = () => generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
const app = await startTestServer();
let browser;
try {
  const registered = await app.call('/api/admin/partners', {
    method: 'POST', body: { id: 'keys-browser', name: 'Keys Browser Org', partnerType: 'volunteer_site', publicKeyPem: pem() },
  });
  assert.equal(registered.status, 201, registered.text);
  browser = await browserDriver();
  const { evaluate, wait, navigate } = browser;
  await navigate(`${app.baseUrl}/signin.html`);
  await wait("document.querySelector('#username')");
  await evaluate(`document.querySelector('#username').value = 'tester';
    document.querySelector('#password').value = ${JSON.stringify(TEST_PASSWORD)};
    document.querySelector('form').requestSubmit();`);
  await wait("location.pathname === '/caseworker.html' || document.querySelector('.queue-row')");
  await navigate(`${app.baseUrl}/review.html`);
  await wait("document.querySelector('#partner-administration')");
  await evaluate("document.querySelector('#partner-administration summary').click()");
  await wait("[...document.querySelectorAll('summary')].some((s) => s.textContent === 'Signing keys for Keys Browser Org')");
  await evaluate("[...document.querySelectorAll('summary')].find((s) => s.textContent === 'Signing keys for Keys Browser Org').click()");
  await wait("document.body.textContent.includes('Key 1 · active')");
  assert.equal(await evaluate("document.body.textContent.includes('BEGIN PUBLIC KEY')"), false);

  const second = JSON.stringify(pem());
  await evaluate(`document.querySelector('#add-key-keys-browser').value = ${second};
    document.querySelector('#add-key-keys-browser').form.requestSubmit();`);
  await wait("document.body.textContent.includes('Key 2 · active')");
  assert.match(await evaluate('document.body.textContent'), /Key added\. The old key still works until you revoke it\./);

  await evaluate("window.prompt = () => 'Rotated to the new key'");
  await evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent === 'Revoke key').click()");
  await wait("document.body.textContent.includes('Key 1 · revoked')");
  assert.match(await evaluate('document.body.textContent'), /revoked .* by Test Caseworker: Rotated to the new key/);
  assert.equal(app.db.prepare("SELECT status FROM partner_keys WHERE partner_id = 'keys-browser' ORDER BY id").all().map((r) => r.status).join(','), 'revoked,active');

  await evaluate("document.querySelector('#add-key-keys-browser').value = '-----BEGIN PRIVATE KEY-----'; document.querySelector('#add-key-keys-browser').form.requestSubmit();");
  await wait("document.body.textContent.includes('Do not send a private key.')");
  assert.deepEqual(browser.exceptions, [], 'no page errors');
  console.log('Partner keys browser check passed.');
} finally {
  if (browser) await browser.close();
  await app.close();
}
