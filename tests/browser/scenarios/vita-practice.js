import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadRuleSets } from '../../../src/calculation/snapRules.js';
import { openDatabase } from '../../../src/database/openDatabase.js';
import { createFederalSnapScreeningReferenceStore } from '../../../src/rules/snapScreeningReferenceStore.js';
import { startTestServer } from '../../helpers/startTestServer.js';
import { browserDriver } from '../../../scripts/browser/driver.js';

const residentId = 'user_VitaResident';
const agencyId = 'california-demo';
const taxReturn = JSON.parse(readFileSync(new URL('../../fixtures/vita-practice-return.json', import.meta.url), 'utf8'));
const sourceDbs = new Map();
const federalDb = openDatabase(':memory:');
const app = await startTestServer({
  signedIn: false,
  multiAgency: true,
  neutralEntry: true,
  staffAuthMode: 'clerk',
  seedInvitationSender: false,
  vitaScreening: {
    readFederal: createFederalSnapScreeningReferenceStore(
      federalDb,
      loadRuleSets(fileURLToPath(new URL('../../../rules/', import.meta.url))),
    ),
  },
  vitaStoreForAgency(id) {
    const sourceDb = openDatabase(':memory:');
    sourceDbs.set(id, sourceDb);
    return { vitaSourceDb: sourceDb, vitaBoundaryKey: randomBytes(32) };
  },
});
let gateway;
let browser;
try {
  const sourceDb = sourceDbs.get(agencyId);
  sourceDb.prepare(`INSERT INTO vita_test_returns (tenant_id,tax_year,annual_income,household_size,children)
    VALUES (?,?,?,?,?)`).run(agencyId, taxReturn.taxYear, taxReturn.annualIncome, taxReturn.householdSize, taxReturn.children);

  app.server.prependListener('request', (request) => {
    request.staffClerkId = request.headers['x-test-user'] === residentId ? residentId : null;
  });
  const account = await app.call('/api/resident/account', {
    method: 'POST',
    body: {},
    anonymous: true,
    headers: { host: 'california-demo.localhost', 'x-test-user': residentId },
  });
  assert.equal(account.status, 201, account.text);

  const authPage = readFileSync(new URL('../../../public/staff-auth.html', import.meta.url));
  gateway = createServer((request, response) => {
    const identity = request.headers['x-test-user'] === residentId ? residentId : null;
    if (new URL(request.url, 'http://fixture.local').pathname === '/api/auth/oidc/session') {
      response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify({
        provider: 'oidc', signedIn: Boolean(identity), userId: identity,
        email: null, name: identity ? 'Resident' : null,
      }));
      return;
    }
    if (new URL(request.url, 'http://fixture.local').pathname === '/vita-practice') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(authPage);
      return;
    }
    request.staffClerkId = identity;
    app.server.emit('request', request, response);
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const browserOrigin = new URL(app.baseUrl);
  browserOrigin.hostname = 'california-demo.localhost';
  browserOrigin.port = String(gateway.address().port);
  const pageUrl = new URL('/vita-practice', browserOrigin);

  browser = await browserDriver();
  const { send, evaluate, wait, navigate, responsive } = browser;
  await send('Network.setExtraHTTPHeaders', { headers: { 'x-test-user': residentId } });
  await navigate(pageUrl.href);
  try {
    await wait("document.querySelector('.vita-start-panel') && document.querySelector('.vita-practice h1')");
  } catch (error) {
    console.error('VITA browser state:', await evaluate(`({
      title: document.title,
      path: location.pathname,
      headings: [...document.querySelectorAll('h1,h2')].map((heading) => heading.textContent),
      alerts: [...document.querySelectorAll('[role=alert]')].map((item) => item.textContent),
      body: document.body.textContent.slice(0, 500),
    })`));
    console.error('Browser errors:', browser.exceptions, browser.networkErrors);
    throw error;
  }
  assert.equal(await evaluate("document.querySelector('.vita-disclosure')?.textContent.includes('Do not enter real tax information')"), true);

  const press = async (key) => {
    const code = key === ' ' ? 'Space' : key;
    const text = key === 'Enter' ? '\r' : undefined;
    const windowsVirtualKeyCode = key === 'Tab' ? 9 : key === 'Enter' ? 13 : key === ' ' ? 32 : undefined;
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown', key, code, ...(text ? { text } : {}), windowsVirtualKeyCode,
    });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  };
  await press('Tab');
  assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true, 'The authenticated shell exposes its skip link first');
  await press('Enter');
  assert.equal(await evaluate("document.activeElement.id"), 'main-content', 'The shell skip link moves focus into the page');
  await press('Tab');
  assert.equal(await evaluate("document.activeElement.matches('.vita-skip-link')"), true, 'VITA exposes a second skip link for its long workflow');
  await press('Enter');
  assert.equal(await evaluate("document.activeElement.id"), 'vita-practice-content', 'VITA skip link bypasses the introduction');

  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (await evaluate("document.activeElement.matches('button') && document.activeElement.textContent.trim()==='Self-preparation'")) break;
    await press('Tab');
  }
  assert.equal(await evaluate("document.activeElement.textContent.trim()"), 'Self-preparation', 'Keyboard focus reaches the resident practice action');
  await press('Enter');
  // The page moves focus in an effect that runs after the title renders, so wait for the focus too.
  await wait("document.querySelector('#vita-case-title')?.textContent && document.querySelector('.vita-feedback[role=\"status\"]') && document.activeElement?.id === 'vita-case-title'");
  assert.equal(await evaluate("document.activeElement.id"), 'vita-case-title', 'Opening a return moves focus to the current stage');
  assert.equal(await evaluate("document.querySelector('.vita-feedback').textContent"), 'Your practice record is ready.');
  assert.equal(await evaluate("document.querySelector('.vita-record-facts')?.textContent.includes('Tax year')"), true);
  assert.equal(await evaluate("document.querySelector('.vita-footer-note').textContent.includes('not a legal determination or a filed return')"), true);
  await responsive('VITA resident practice');
  assert.deepEqual(browser.exceptions, []);
  assert.deepEqual(browser.networkErrors, []);
  console.log('VITA resident browser journey passed: shell and workflow skip links, keyboard start, announced save status, moved focus, and 390/768/1280px checks.');
} finally {
  if (browser) await browser.close();
  if (gateway?.listening) await new Promise((resolve) => gateway.close(resolve));
  for (const db of sourceDbs.values()) db.close();
  await app.close();
  federalDb.close();
}
