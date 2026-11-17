// Exercise the actual anonymous gateway and public-to-resident handoff.
// Uses only an existing synthetic development agency, never a staff grant.
import assert from 'node:assert/strict';
import { browserDriver } from './browser/driver.js';

const originArg = process.argv.indexOf('--origin');
assert.ok(originArg > 0 && process.argv[originArg + 1], 'Supply --origin with the running development URL');
const origin = new URL(process.argv[originArg + 1]).origin;
assert.match(origin, /^https?:\/\//);
const browser = await browserDriver();
try {
  await browser.navigate(`${origin}/`);
  await browser.wait("document.querySelector('#hero-title') && document.querySelector('#agency-choice')?.options.length > 1");
  await browser.responsive('Public landing');
  assert.equal(await browser.evaluate('/\\bworkspaces?\\b/i.test(document.body.innerText)'), false);
  assert.equal(await browser.evaluate("document.querySelector('[data-staff-sign-in]').getAttribute('href')"), '/staff-auth.html');
  const entry = await browser.evaluate("fetch('/api/entry').then(r=>r.json())");
  assert.equal(entry.sharedPreview, true, 'The handoff check is restricted to shared development preview');
  assert.ok(entry.agencies.some((agency) => agency.agencyId === 'synthetic-demo' && agency.previewEntry === true));
  await browser.evaluate("document.querySelector('a[href=\"/resident\"]').click()");
  await browser.wait("location.pathname === '/home.html' && document.querySelector('#agency-destination')?.value === '/resident'");
  assert.equal(await browser.evaluate('document.activeElement.id'), 'agency-choice');
  await browser.evaluate(`(() => {
    const agency = document.querySelector('#agency-choice');
    agency.value = 'synthetic-demo';
    agency.dispatchEvent(new Event('change'));
    document.querySelector('#agency-route-form').requestSubmit();
  })()`);
  await browser.wait("location.pathname === '/resident' && document.body.textContent.includes('Sign in to continue')");
  assert.equal(await browser.evaluate('/\\bworkspaces?\\b/i.test(document.body.innerText)'), false);
  assert.equal(await browser.evaluate("document.body.textContent.includes('applications could not be loaded')"), false);
  assert.equal(await browser.evaluate("fetch('/api/session').then(r=>r.json()).then(s=>s.agencyId)"), 'synthetic-demo');
  await browser.navigate(`${origin}/home.html`);
  await browser.wait("document.querySelector('#agency-choice')?.value === 'synthetic-demo'");
  await browser.evaluate(`(() => {
    const agency = document.querySelector('#agency-choice');
    agency.value = 'synthetic-demo';
    agency.dispatchEvent(new Event('change'));
    document.querySelector('#agency-destination').value = '/program-cases.html?applicant=1';
    document.querySelector('#agency-route-form').requestSubmit();
  })()`);
  await browser.wait("location.pathname === '/program-cases.html' && document.querySelector('h1')");
  assert.equal(await browser.evaluate('location.search'), '?applicant=1');
  const session = await browser.evaluate("fetch('/api/session').then(r=>r.json()).then(s=>({agencyId:s.agencyId,user:s.user}))");
  assert.equal(session.agencyId, 'synthetic-demo');
  assert.equal(session.user, null);
  assert.equal(await browser.evaluate("fetch('/api/cases').then(r=>r.status)"), 401);
  await browser.navigate(`${origin}/staff-auth.html`);
  await browser.wait("document.querySelector('#identity-heading')?.textContent === 'Signed out'");
  assert.equal(await browser.evaluate('/\\bworkspaces?\\b/i.test(document.body.innerText)'), false);
  assert.equal(await browser.evaluate("document.body.textContent.includes('Agency staff or platform administrator?')"), true);
  assert.equal(await browser.evaluate("document.querySelector('a[href=\"/platform-owner.html\"]') !== null"), true);
  assert.equal(browser.exceptions.length, 0, browser.exceptions.join('\n'));
  console.log('Public gateway, responsive controls, agency handoff, denied staff access, and separate owner sign-in passed.');
} finally {
  await browser.close();
}
