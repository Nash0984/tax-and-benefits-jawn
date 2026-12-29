import assert from 'node:assert/strict';
import { startTestServer } from '../../helpers/startTestServer.js';
import { seedPartnerEvaluation } from '../../helpers/partnerEvaluationFixture.js';
import { browserDriver } from '../../../scripts/browser/driver.js';

// Maintained version of the prior workspace-only check. Uses isolated fictional
// stores, real Z3 execution and the existing test authentication boundary.
const app = await startTestServer();
let browser;
try {
  const fixture = await seedPartnerEvaluation(app);
  await fixture.submit('browser-record-approved', 80);
  assert.equal((await fixture.approve('browser-record-approved')).status, 200);
  await fixture.submit('browser-record-pending', 20);
  const auth = await app.signIn('worker');
  browser = await browserDriver();
  const { send, evaluate, wait, navigate, responsive } = browser;
  const key = async (key, code, windowsVirtualKeyCode) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  };
  const [name, value] = auth.cookie.split('=');
  assert.equal((await send('Network.setCookie', {
    name, value, url: app.baseUrl, httpOnly: true, sameSite: 'Lax',
  })).success, true);
  await navigate(`${app.baseUrl}/review.html`);
  await wait("document.querySelector('.queue-row')");
  await key('Tab', 'Tab', 9);
  assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true, 'Partner review exposes a skip link');
  await key('Enter', 'Enter', 13);
  assert.equal(await evaluate("document.activeElement.id"), 'detail', 'The partner-review skip link focuses its main record area');
  await evaluate("document.querySelector('.queue-row').click()");
  await wait("document.querySelector('#pe-month') && document.querySelector('.pe-empty')");
  assert.equal(await evaluate("document.querySelector('#pe-month').value"), '2026-11');
  assert.equal(await evaluate("document.querySelector('#pe-month').labels.length"), 1);
  assert.equal(await evaluate("Array.from(document.querySelector('.pe-panel').childNodes).some(node=>node.nodeType===3&&node.textContent==='null')"), false);
  await evaluate("document.querySelector('.pe-controls button').click()");
  await wait("document.querySelector('.pe-history-item')?.innerText.includes('Hours met')");
  assert.equal(app.db.prepare("SELECT review_status FROM partner_records WHERE record_id='browser-record-pending'").get().review_status, 'pending');
  assert.equal(await evaluate("document.querySelector('.pe-llm').innerText.includes('Turned off')"), true);
  await evaluate("document.querySelector('.pe-proof-button').click()");
  await wait("document.querySelector('.pe-proof').innerText.includes('Original Z3 proof saved.')");
  assert.equal(await evaluate("document.querySelector('.pe-proof').innerText.includes('Different-result check:')"), true);
  assert.equal(await evaluate("document.querySelector('.pe-proof details').open"), false, 'Detailed proof fields stay collapsed until requested');
  await responsive('Partner evidence evaluation');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await browser.screenshot('partner-evaluation-review-mobile');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await browser.screenshot('partner-evaluation-review');

  // Staff approval changes the usable evidence and invalidates the old result.
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Approve').click()");
  await wait("!document.querySelector('.queue-row')");
  await evaluate("document.getElementById('queue-filter').value='approved';document.getElementById('queue-filter').dispatchEvent(new Event('change'))");
  await wait("document.querySelector('.queue-row')");
  await evaluate("document.querySelector('.queue-row').click()");
  await wait("document.querySelector('.pe-history')?.innerText.includes('Evidence or its review changed')");
  await evaluate("document.querySelector('.pe-controls button').click()");
  await wait("document.querySelector('.pe-history-item')?.innerText.includes('Hours 100')");

  // Partner contact display and Ed25519 signed state determination support report.
  assert.equal(await evaluate("document.body.innerText.includes('Partner contact')"), true, 'Partner review shows Partner contact row');
  await evaluate("Array.from(document.querySelectorAll('details.disclosure summary')).find((s) => s.textContent === 'Generate signed state report').click()");
  await wait("document.querySelector('#report-from') && document.querySelector('#report-to')");
  assert.equal(await evaluate("document.querySelector('#report-from').value"), '2026-11');
  assert.equal(await evaluate("document.querySelector('#report-to').value"), '2026-11');
  await evaluate("document.querySelector('#report-from').closest('form').querySelector('button[type=\"submit\"]').click()");
  await wait("document.body.innerText.includes('Signed report ready') && Boolean(document.querySelector('a[download]'))");
  assert.equal(await evaluate("document.querySelector('a[download]').textContent"), 'Download signed JSON report');

  // Admin can update partner street address and point of contact for CMS 91 FR 33400 confirmation.
  const adminAuth = await app.signIn('tester');
  const adminSplit = adminAuth.cookie.indexOf('=');
  assert.equal((await send('Network.setCookie', {
    name: adminAuth.cookie.slice(0, adminSplit),
    value: adminAuth.cookie.slice(adminSplit + 1),
    url: app.baseUrl,
    httpOnly: true,
    sameSite: 'Lax',
  })).success, true);
  await navigate(`${app.baseUrl}/review.html`);
  await wait("document.querySelector('#partner-administration > summary')");
  await evaluate("document.querySelector('#partner-administration > summary').click()");
  await wait("document.querySelector('#contact-address-synthetic-evidence-site')");
  await evaluate("document.querySelector('#contact-address-synthetic-evidence-site').closest('details').querySelector('summary').click()");
  await evaluate(`(() => {
    document.querySelector('#contact-address-synthetic-evidence-site').value = '100 Civic Plaza, Baltimore, MD 21201';
    document.querySelector('#contact-name-synthetic-evidence-site').value = 'Jordan Lee';
    document.querySelector('#contact-email-synthetic-evidence-site').value = 'jordan.lee@example.org';
    document.querySelector('#contact-phone-synthetic-evidence-site').value = '410-555-0144';
    document.querySelector('#contact-address-synthetic-evidence-site').closest('form').querySelector('button[type="submit"]').click();
  })()`);
  await wait("document.querySelector('#partner-administration')?.innerText.includes('Address: 100 Civic Plaza, Baltimore, MD 21201') && document.querySelector('#partner-administration')?.innerText.includes('Contact: Jordan Lee')");

  assert.deepEqual(browser.exceptions, []);
  assert.deepEqual(browser.networkErrors, []);
  console.log('PASS: partner evidence, real Z3 proof, pending evidence exclusion, staff approval, stale/fresh evaluations, signed report, admin contact editing and responsive layouts.');
} finally {
  if (browser) await browser.close();
  await app.close();
}
