// Exercise public entry, the loaded Clerk sign-in page, and the authenticated
// root entry using only an existing synthetic development identity.
import assert from 'node:assert/strict';
import { clerkClient } from '@clerk/express';
import { browserDriver } from './browser/driver.js';
import { assertDevelopmentProvisioning, developmentAccount } from '../src/seed/developmentAccounts.js';

assertDevelopmentProvisioning();

const originArg = process.argv.indexOf('--origin');
assert.ok(originArg > 0 && process.argv[originArg + 1], 'Supply --origin with the running development URL');
const origin = new URL(process.argv[originArg + 1]).origin;
assert.match(origin, /^https?:\/\//);
const browser = await browserDriver();
let signInTicket;
let authenticatedRootVerified = false;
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

  await browser.navigate(`${origin}/sign-in`);
  await browser.wait(`window.Clerk?.loaded
    && document.querySelector('input[type="email"], input[name*="identifier"]')
    && document.querySelector('#development-code')
    && /sign in/i.test(document.body.innerText)`);
  assert.equal(await browser.evaluate('location.pathname'), '/sign-in');
  assert.equal(await browser.evaluate(`Boolean(document.querySelector('input[type="email"], input[name*="identifier"]')
    ?.closest('form'))`), true, 'The loaded Clerk sign-in form is present, not just the application shell');

  const account = developmentAccount('synthetic-demo', 'caseworker');
  const identities = await clerkClient.users.getUserList({ externalId: [account.externalId], limit: 2 });
  assert.equal(identities.data.length, 1, 'Use the existing provisioned synthetic development identity');
  const identity = identities.data[0];
  assert.equal(identity.externalId, account.externalId);
  assert.deepEqual(identity.privateMetadata?.jawnDevelopment, {
    version: 1, agencyId: account.agencyId, kind: account.kind,
  }, 'The identity must be marked as the provisioned synthetic caseworker');
  signInTicket = await clerkClient.signInTokens.createSignInToken({
    userId: identity.id,
    expiresInSeconds: 300,
  });
  await browser.evaluate(`(() => {
    const details = document.querySelector('#development-sign-in');
    details.open = true;
    const input = document.querySelector('#development-code');
    input.value = ${JSON.stringify(signInTicket.token)};
    input.closest('form').requestSubmit();
  })()`);
  await browser.wait(`location.pathname === '/'
    && window.Clerk?.user
    && document.querySelector('#identity-heading')?.textContent.trim() !== 'Signed out'
    && ['Your agency services', 'Choose your agency'].includes(
      document.querySelector('.workspace-intro h1')?.textContent.trim()
    )`);
  assert.equal(await browser.evaluate('location.pathname'), '/', 'Authenticated entry must remain at the root URL');
  const expectedIdentity = [identity.firstName, identity.lastName].filter(Boolean).join(' ')
    || account.email;
  assert.equal(await browser.evaluate("document.querySelector('#identity-heading')?.textContent.trim()"),
    expectedIdentity, 'The authenticated root must show the synthetic signed-in identity');
  assert.equal(await browser.evaluate("document.querySelector('[role=\"alert\"]')?.textContent.includes('Agency options unavailable') ?? false"),
    false, 'WorkspaceEntry must finish loading agency options without an error');
  assert.equal(await browser.evaluate("fetch('/api/entry').then(r=>r.json()).then(entry=>entry.clerkSignedIn)"),
    true, 'The root view must be backed by the authenticated Clerk session');
  authenticatedRootVerified = true;

  assert.equal(browser.exceptions.length, 0, browser.exceptions.join('\n'));
  console.log('Public root, loaded Clerk sign-in, authenticated WorkspaceEntry at /, responsive controls, and public handoffs passed.');
} finally {
  try {
    if (await browser.evaluate('Boolean(window.Clerk?.user)')) {
      await browser.evaluate('window.Clerk.signOut({ redirectUrl: "/sign-in" })');
    }
  } catch { /* the browser may already be closing or navigating */ }
  if (signInTicket && !authenticatedRootVerified) {
    try { await clerkClient.signInTokens.revokeSignInToken(signInTicket.id); } catch { /* never expose ticket details */ }
  }
  await browser.close();
}
