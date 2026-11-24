import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';

const app = await startTestServer({ signedIn: false });
const setup = app.staff.issueOwnerSetup('agency-owner browser check');
const username = `owner-${randomBytes(5).toString('hex')}`;
const password = randomBytes(24).toString('base64url');
const staffBefore = app.db.prepare('SELECT id, password_hash FROM staff_users').all();
let browser;

try {
  browser = await browserDriver();
  const { navigate, evaluate, wait, responsive } = browser;

  await navigate(`${app.baseUrl}/signin.html`);
  await wait("document.querySelector('a[href=\"/setup.html\"]')");
  await evaluate("document.querySelector('a[href=\"/setup.html\"]').click()");
  await wait("document.querySelector('#setup-code')");
  await responsive('Agency owner setup');

  await evaluate(`(() => {
    document.querySelector('#setup-code').value = ${JSON.stringify(setup.code)};
    document.querySelector('#owner-username').value = ${JSON.stringify(username)};
    document.querySelector('#owner-name').value = 'Browser Check Owner';
    document.querySelector('#owner-password').value = ${JSON.stringify(password)};
    document.querySelector('#owner-confirm').value = 'mismatched-password';
    document.querySelector('form').requestSubmit();
  })()`);
  await wait("document.body.innerText.includes('The passwords do not match.')");
  assert.equal(await evaluate("document.activeElement.id"), 'owner-confirm');

  await evaluate(`(() => {
    document.querySelector('#owner-confirm').value = ${JSON.stringify(password)};
    document.querySelector('form').requestSubmit();
  })()`);
  await wait("document.querySelector('h1')?.textContent === 'Your owner account is ready'");

  const session = await evaluate("(async () => (await fetch('/api/session')).json())()");
  assert.equal(session.user.isOwner, true);
  assert.equal(session.user.role, 'admin');
  assert.equal((await evaluate("(async () => (await fetch('/api/admin/staff')).status)()")), 200);
  assert.deepEqual(
    app.db.prepare('SELECT id, password_hash FROM staff_users WHERE is_owner = 0').all(),
    staffBefore,
    'Owner setup leaves existing staff accounts and credentials unchanged',
  );
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM staff_users WHERE is_owner = 1').get().count, 1);

  await navigate(`${app.baseUrl}/caseworker.html`);
  await wait("document.querySelector('#caseworker-name')?.textContent.includes('Agency owner')");
  await navigate(`${app.baseUrl}/setup.html`);
  await wait("document.querySelector('h1')?.textContent === 'Owner setup is complete'");
  assert.equal(await evaluate("document.querySelector('#setup-code')"), null);
  assert.deepEqual(browser.exceptions, []);
  console.log('PASS: first agency-owner setup, real server session, account preservation, closed registration, and responsive labeled form.');
} finally {
  if (browser) await browser.close();
  await app.close();
}
