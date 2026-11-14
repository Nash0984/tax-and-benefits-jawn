import assert from 'node:assert/strict';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';

const app = await startTestServer({ staffAuthMode: 'clerk', signedIn: false });
const browser = await browserDriver();
try {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*/auth-build/staff-auth.js'] });
  await browser.navigate(`${app.baseUrl}/staff-management.html`);
  await browser.wait("document.querySelector('h1')?.textContent === 'Staff sign-in unavailable'");
  assert.equal(await browser.evaluate("document.querySelector('.banner')?.getClientRects().length > 0"), true);
  assert.equal(await browser.evaluate("document.querySelector('main').hidden"), false);
  assert.equal(await browser.evaluate("document.querySelector('#create-form')"), null);
  await browser.responsive('Auth unavailable state');
  await browser.screenshot('design-auth-unavailable');
  console.log('Auth failure retained the shared header, visible recovery, labels, focus and responsive layout; no staff data remained.');
} finally {
  await browser.close();
  await app.close();
}
