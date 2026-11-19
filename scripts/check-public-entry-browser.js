// Exercise public entry, the loaded Clerk sign-in page, and the authenticated
// root entry using only an existing synthetic development identity.
import assert from 'node:assert/strict';
import { clerkClient } from '@clerk/express';
import { browserDriver } from './browser/driver.js';
import {
  assertDevelopmentProvisioning,
  developmentAccount,
  developmentResidentAccount,
} from '../src/seed/developmentAccounts.js';

assertDevelopmentProvisioning();

const originArg = process.argv.indexOf('--origin');
assert.ok(originArg > 0 && process.argv[originArg + 1], 'Supply --origin with the running development URL');
const origin = new URL(process.argv[originArg + 1]).origin;
assert.match(origin, /^https?:\/\//);
const browser = await browserDriver();
let signInTicket;
let residentBrowser;
let residentSignInTicket;
let authenticatedRootVerified = false;
let residentRootVerified = false;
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
  await browser.wait("document.activeElement.id === 'agency-choice'");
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

  // Residents use a separate temporary profile so staff cookies and page state
  // cannot make the resident root check pass accidentally.
  residentBrowser = await browserDriver();
  await residentBrowser.navigate(`${origin}/sign-in`);
  await residentBrowser.wait(`window.Clerk?.loaded
    && document.querySelector('#development-code')
    && document.querySelector('input[type="email"], input[name*="identifier"]')`);
  const residentAccount = developmentResidentAccount('california-demo', 'resident-income');
  const residentIdentities = await clerkClient.users.getUserList({
    externalId: [residentAccount.externalId],
    limit: 2,
  });
  assert.equal(residentIdentities.data.length, 1, 'Use the existing provisioned synthetic resident identity');
  const residentIdentity = residentIdentities.data[0];
  assert.equal(residentIdentity.externalId, residentAccount.externalId);
  assert.deepEqual(residentIdentity.privateMetadata?.jawnDevelopmentResident, {
    version: 1, agencyId: residentAccount.agencyId, kind: residentAccount.kind,
  }, 'The identity must be marked as the provisioned synthetic resident');
  residentSignInTicket = await clerkClient.signInTokens.createSignInToken({
    userId: residentIdentity.id,
    expiresInSeconds: 300,
  });
  await residentBrowser.evaluate(`(() => {
    const details = document.querySelector('#development-sign-in');
    details.open = true;
    const input = document.querySelector('#development-code');
    input.value = ${JSON.stringify(residentSignInTicket.token)};
    input.closest('form').requestSubmit();
  })()`);
  await residentBrowser.wait(`location.pathname === '/'
    && window.Clerk?.user
    && document.querySelector('#identity-heading')?.textContent.trim() !== 'Signed out'
    && ['Your agency services', 'Choose your agency'].includes(
      document.querySelector('.workspace-intro h1')?.textContent.trim()
    )`);
  assert.equal(await residentBrowser.evaluate('location.pathname'), '/',
    'An authenticated resident must remain at the root URL');
  const expectedResident = [residentIdentity.firstName, residentIdentity.lastName].filter(Boolean).join(' ')
    || residentAccount.email;
  assert.equal(await residentBrowser.evaluate("document.querySelector('#identity-heading')?.textContent.trim()"),
    expectedResident, 'The root must show the signed-in resident identity');
  const residentRootEntry = await residentBrowser.evaluate("fetch('/api/entry').then(r=>r.json())");
  assert.equal(residentRootEntry.clerkSignedIn, true);
  assert.equal(residentRootEntry.membership, null, 'The resident identity must not have staff membership');
  assert.equal(residentRootEntry.isPlatformOwner, false, 'The resident identity must not have owner access');
  assert.equal(await residentBrowser.evaluate("document.querySelector('#owner-start-heading') === null"), true);
  assert.equal(await residentBrowser.evaluate("document.querySelector('a[href=\"/caseworker.html\"]') === null"), true);

  // Select the synthetic agency through the preview UI, then revisit the root.
  // This ensures staff APIs are tested with an agency scope, not just blocked
  // because the shared preview has no agency selected.
  await residentBrowser.evaluate(`(() => {
    const agency = document.querySelector('#workspace-agency');
    agency.value = 'california-demo';
    agency.dispatchEvent(new Event('change', { bubbles: true }));
    [...document.querySelectorAll('button')]
      .find((button) => button.textContent.trim() === 'Open selected agency').click();
  })()`);
  await residentBrowser.wait('location.pathname === "/staff-auth.html" && document.querySelector("#roles-heading")');
  await residentBrowser.navigate(`${origin}/`);
  await residentBrowser.wait(`location.pathname === '/'
    && document.querySelector('#roles-heading')
    && document.querySelector('#resident-entry-heading')?.textContent.trim() === 'Your applications'`);
  assert.equal(await residentBrowser.evaluate('location.pathname'), '/',
    'The resident WorkspaceEntry must remain available at the root after agency selection');
  const scopedResidentEntry = await residentBrowser.evaluate("fetch('/api/entry').then(r=>r.json())");
  const selectedEntry = await browser.evaluate(`fetch('/api/entry').then(r=>r.json()).then(entry=>({
    currentAgencyId: entry.currentAgencyId, membership: entry.membership
  }))`);
  assert.equal(selectedEntry.currentAgencyId, account.agencyId,
    'The authenticated WorkspaceEntry must have the expected agency context before switching accounts');
  assert.ok(selectedEntry.membership, 'The signed-in test identity must have an agency membership');

  await browser.evaluate(`[...document.querySelectorAll('button')]
    .find((button) => button.textContent.trim() === 'Switch account').click()`);
  await browser.wait(`(location.pathname === '/sign-in' && window.Clerk?.loaded && !window.Clerk.user)
    || document.querySelector('#identity-heading')?.textContent.trim() === 'Signed out'
    || document.querySelector('.workspace-account ~ [role="status"]')`);
  const switchedState = await browser.evaluate(`({
    pathname: location.pathname,
    clerkLoaded: Boolean(window.Clerk?.loaded),
    clerkSignedIn: Boolean(window.Clerk?.user),
    identity: document.querySelector('#identity-heading')?.textContent.trim() ?? null,
    status: document.querySelector('.workspace-account ~ [role="status"]')?.textContent.trim() ?? null
  })`);
  assert.equal(switchedState.clerkSignedIn, false,
    `Switch account did not clear the Clerk identity: ${JSON.stringify(switchedState)}`);
  assert.ok(['/','/sign-in'].includes(switchedState.pathname),
    `Switch account navigated to an unexpected page: ${JSON.stringify(switchedState)}`);
  assert.equal(await browser.evaluate("fetch('/api/entry').then(r=>r.json()).then(entry=>entry.clerkSignedIn)"),
    false, 'Switch account must end the Clerk identity');

  if (switchedState.pathname !== '/sign-in') await browser.navigate(`${origin}/sign-in`);
  await browser.wait(`window.Clerk?.loaded
    && !window.Clerk.user
    && document.querySelector('input[type="email"], input[name*="identifier"]')
    && document.querySelector('#development-code')
    && /sign in/i.test(document.body.innerText)`);
  assert.equal(await browser.evaluate('location.pathname'), '/sign-in');
  assert.equal(await browser.evaluate(`Boolean(document.querySelector('input[type="email"], input[name*="identifier"]')
    ?.closest('form'))`), true, 'Switch account must leave the secure Clerk sign-in page available');

  await browser.navigate(`${origin}/`);
  await browser.wait(`location.pathname === '/'
    && document.querySelector('#hero-title')
    && document.querySelector('#agency-choice')`);
  const returnedRoot = await browser.evaluate(`(async () => {
    const entry = await fetch('/api/entry').then((response) => response.json());
    return {
      clerkSignedIn: Boolean(window.Clerk?.user),
      clerkEntrySignedIn: entry.clerkSignedIn,
      currentAgencyId: entry.currentAgencyId,
      publicAgencyChoice: document.querySelector('#agency-choice')?.value ?? null,
      workspaceAgencyChoice: document.querySelector('#workspace-agency')?.value ?? null,
      identity: document.querySelector('#identity-heading')?.textContent.trim() ?? null
    };
  })()`);
  assert.deepEqual({
    clerkSignedIn: returnedRoot.clerkSignedIn,
    clerkEntrySignedIn: returnedRoot.clerkEntrySignedIn,
    currentAgencyId: returnedRoot.currentAgencyId,
  }, { clerkSignedIn: false, clerkEntrySignedIn: false, currentAgencyId: null },
    'Returning to / must not restore the previous identity or agency selection');
  for (const selectedAgency of [returnedRoot.publicAgencyChoice, returnedRoot.workspaceAgencyChoice]) {
    if (selectedAgency !== null) assert.equal(selectedAgency, '',
      'A root agency chooser must not restore the prior selection after switching accounts');
  }
  assert.equal(returnedRoot.identity?.includes(expectedIdentity) ?? false, false,
    'The previous identity must not appear in the signed-out root view');
  assert.equal(await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(expectedIdentity)})`),
    false, 'The previous identity must not remain visible after returning to /');

  assert.equal(scopedResidentEntry.currentAgencyId, 'california-demo');
  assert.equal(scopedResidentEntry.membership, null);
  assert.equal(scopedResidentEntry.isPlatformOwner, false);
  assert.equal(await residentBrowser.evaluate("document.querySelector('a[href=\"/resident\"]') !== null"), true,
    'The root must offer the resident applications workspace');
  for (const href of ['/caseworker.html', '/program-cases.html', '/support.html', '/staff-management.html']) {
    assert.equal(await residentBrowser.evaluate(
      `document.querySelector('a[href=${JSON.stringify(href)}]') === null`,
    ), true, `The resident root must not offer the staff-only destination ${href}`);
  }
  assert.equal(await residentBrowser.evaluate("fetch('/api/cases').then(r=>r.status)"), 403,
    'A resident identity must not read staff case APIs');
  assert.equal(await residentBrowser.evaluate("fetch('/api/admin/staff').then(r=>r.status)"), 403,
    'A resident identity must not read staff administration APIs');
  assert.equal(await residentBrowser.evaluate(`fetch('/api/platform/access', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agencyId: 'california-demo', reasonCode: 'case_review' }),
  }).then(r=>r.status)`), 403, 'A resident identity must not request platform-owner access');
  residentRootVerified = true;

  assert.equal(browser.exceptions.length, 0, browser.exceptions.join('\n'));
  assert.equal(residentBrowser.exceptions.length, 0, residentBrowser.exceptions.join('\n'));
  console.log('Public handoffs, authenticated staff and resident roots, account switching, and resident-safe staff access checks passed.');
} finally {
  try {
    if (await browser.evaluate('Boolean(window.Clerk?.user)')) {
      await browser.evaluate('window.Clerk.signOut({ redirectUrl: "/sign-in" })');
    }
  } catch { /* the browser may already be closing or navigating */ }
  if (signInTicket && !authenticatedRootVerified) {
    try { await clerkClient.signInTokens.revokeSignInToken(signInTicket.id); } catch { /* never expose ticket details */ }
  }
  if (residentBrowser) {
    try {
      if (await residentBrowser.evaluate('Boolean(window.Clerk?.user)')) {
        await residentBrowser.evaluate('window.Clerk.signOut({ redirectUrl: "/sign-in" })');
      }
    } catch { /* the browser may already be closing or navigating */ }
    await residentBrowser.close();
  }
  if (residentSignInTicket && !residentRootVerified) {
    try { await clerkClient.signInTokens.revokeSignInToken(residentSignInTicket.id); } catch { /* never expose ticket details */ }
  }
  await browser.close();
}
