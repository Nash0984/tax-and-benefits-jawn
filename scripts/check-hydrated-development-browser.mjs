// Uses real, provisioned Clerk development accounts and the running database.
// No request identity injection, test server, fake session or alternate view.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { browserDriver } from './browser/driver.js';
import { developmentBrowserCase } from './browser/developmentCase.js';
import { checkStaffDestinations, openInformationJourney, respondToInformationJourney,
  verifyRenewalChangeJourney, checkDirectoryWayfinding } from './browser/workflowJourneys.js';
import { approveNoticeJourney, prepareNoticeJourney, readNoticeAsResident } from './browser/noticeJourney.js';
import { clerkClient } from '@clerk/express';
import {
  assertDevelopmentProvisioning, developmentAccount, developmentResidentAccount,
} from '../src/seed/developmentAccounts.js';

assertDevelopmentProvisioning();
const hostname = process.env.DEVELOPMENT_PREVIEW_HOST ?? process.env.REPLIT_DEV_DOMAIN;
assert.match(hostname ?? '', /^[a-z0-9.-]+$/);
const origin = `https://${hostname}`;
const browser = await browserDriver();
const { evaluate, navigate, wait, responsive, screenshot, send } = browser;
let applicantCodeUsed = false;
let programAccess;
const api = (path, body, method = 'POST') => evaluate(`(async () => {
  const response=await fetch(${JSON.stringify(path)}, {credentials:'include',cache:'no-store',
    ${body === undefined ? '' : `method:${JSON.stringify(method)},headers:{'content-type':'application/json'},body:${JSON.stringify(JSON.stringify(body))},`}
  }); let value;try{value=await response.json();}catch{}return {status:response.status,value};
})()`);

async function openSignIn() {
  if (await evaluate('location.pathname !== "/sign-in"')) await navigate(`${origin}/sign-in`);
  await wait('window.Clerk?.loaded && document.querySelector("#development-code")');
}

async function selectAgency() {
  await navigate(`${origin}/staff-auth.html?entry=choose-agency`);
  await wait('document.querySelector("#workspace-agency")');
  await evaluate(`(() => {
    const select=document.querySelector('#workspace-agency');
    select.value='california-demo';select.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await wait(`[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Open selected agency')`);
  await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Open selected agency').click()");
  await wait('location.pathname === "/staff-auth.html" && document.querySelector("[aria-labelledby=roles-heading]")');
  assert.equal((await api('/api/session')).value.agencyId, 'california-demo');
}

async function signIn(kind) {
  await openSignIn();
  const account = developmentAccount('california-demo', kind);
  const identities = await clerkClient.users.getUserList({ externalId: [account.externalId], limit: 1 });
  assert.equal(identities.data[0]?.privateMetadata?.jawnDevelopment?.agencyId, 'california-demo');
  const ticket = await clerkClient.signInTokens.createSignInToken({
    userId: identities.data[0].id, expiresInSeconds: 300,
  });
  await evaluate(`(() => {
    document.querySelector('#development-sign-in').open=true;
    const input=document.querySelector('#development-code');
    input.value=${JSON.stringify(ticket.token)};input.closest('form').requestSubmit();
  })()`);
  await wait('location.pathname === "/" && window.Clerk?.user');
  await wait('document.querySelector("#identity-heading")');
  const session = await api('/api/session');
  assert.equal(session.value.agencyId, 'california-demo');
  assert.equal(session.value.user.role, kind === 'caseworker' ? 'caseworker' : 'admin');
  assert.equal(session.value.isPlatformOwner, false);
  assert.equal((await api('/api/resident/account')).value.account, null,
    'staff access does not silently create a resident membership');
  return session.value;
}

async function signOut() {
  // The public home page deliberately does not load the account workspace.
  await navigate(`${origin}/staff-auth.html`);
  await wait('window.Clerk?.loaded');
  assert.equal((await api('/api/entry/signout', {})).status, 200);
  if (await evaluate('Boolean(window.Clerk.user)')) {
    await evaluate('window.Clerk.signOut({ redirectUrl: "/sign-in" })');
  } else {
    // Access-code applicants have a local session, not a Clerk session to end.
    await navigate(`${origin}/sign-in`);
  }
  await wait('location.pathname === "/sign-in" && window.Clerk?.loaded && !window.Clerk.user && document.querySelector("#development-code")');
}

async function signInResident(kind) {
  await openSignIn();
  const account = developmentResidentAccount('california-demo', kind);
  const identities = await clerkClient.users.getUserList({ externalId: [account.externalId], limit: 1 });
  const identity = identities.data[0];
  assert.equal(identity?.privateMetadata?.jawnDevelopmentResident?.agencyId, 'california-demo');
  assert.equal(identity?.privateMetadata?.jawnDevelopmentResident?.kind, kind);
  const ticket = await clerkClient.signInTokens.createSignInToken({
    userId: identity.id, expiresInSeconds: 300,
  });
  await evaluate(`(() => {
    document.querySelector('#development-sign-in').open=true;
    const input=document.querySelector('#development-code');
    input.value=${JSON.stringify(ticket.token)};input.closest('form').requestSubmit();
  })()`);
  await wait('location.pathname === "/" && window.Clerk?.user');
  // Preview selection is subject-bound; the preceding anonymous applicant's
  // agency selection must not carry over to this newly signed-in identity.
  await selectAgency();
  const session = await api('/api/session');
  assert.equal(session.status, 200);
  assert.equal(session.value.user, null, 'resident identity has no staff grant');
  assert.equal(session.value.isPlatformOwner, false, 'resident identity has no platform-owner grant');
  assert.equal((await api('/api/cases')).status, 403, 'resident cannot read the staff queue');
  assert.equal((await api('/api/admin/staff')).status, 403, 'resident cannot manage staff');
  await navigate(`${origin}/resident`);
  await wait('document.querySelector(".resident-workspace h1")?.textContent === "Your applications"');
  const workspace = await api('/api/resident/workspace');
  assert.equal(workspace.status, 200);
  assert.ok(workspace.value.applications.length > 0);
  assert.equal(workspace.value.applications[0].kind, kind === 'resident-income' ? 'income' : 'program-case');
  const applicationId = workspace.value.applications[0].id;
  await responsive(`Real Clerk ${kind} workspace`);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await screenshot(`live-development-${kind}-390`);

  await navigate(`${origin}/resident`);
  await wait('document.querySelector(".resident-app-card")');
  const resumed = await api('/api/resident/workspace');
  assert.equal(resumed.value.applications[0].id, applicationId, 'linked application resumes after a page reload');
  await navigate(`${origin}/resident/account`);
  await wait('document.querySelector("#resident-identity-heading")');
  assert.equal(await evaluate('document.body.textContent.includes("Manage profile and security")'), true);
  await evaluate(`[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Sign out of this session')).click()`);
  await wait('location.pathname === "/sign-in" && window.Clerk?.loaded && !window.Clerk.user && document.querySelector("#development-code")');
}

async function assertPlatformAccessDenied() {
  const summary = await api('/api/platform/session');
  assert.equal(summary.value.isPlatformOwner, false);
  assert.deepEqual(summary.value.agencies, []);
  assert.equal((await api('/api/platform/access', {
    agencyId: 'oregon-demo', reasonCode: 'case_review',
  })).status, 403);
  assert.equal((await api('/api/platform/development/accounts')).status, 403);
  assert.equal((await api('/api/platform/development/sign-in', {
    agencyId: 'california-demo', kind: 'administrator',
  })).status, 403);
}

try {
  await navigate(`${origin}/platform-owner.html`);
  await wait('window.Clerk?.loaded');
  assert.ok(['/platform-owner.html', '/sign-in'].includes(await evaluate('location.pathname')),
    'platform-owner route remains on the same application origin while auth loads');
  const guestPlatform = await api('/api/platform/session');
  assert.equal(guestPlatform.status, 200);
  assert.equal(guestPlatform.value.isPlatformOwner, false);
  assert.equal(guestPlatform.value.developmentAccountsAvailable, false);
  assert.deepEqual(guestPlatform.value.agencies, [],
    'the public platform session reveals no owner directory or agency details');
  assert.equal((await api('/api/platform/access', {
    agencyId: 'california-demo', reasonCode: 'case_review',
  })).status, 401, 'an unauthenticated browser cannot start platform-owner agency access');

  await navigate(`${origin}/sign-up`);
  await wait('window.Clerk?.loaded && document.body.textContent.includes("Create your account")');
  assert.equal(await evaluate('Boolean(document.querySelector("input"))'), true, 'actual Clerk sign-up form is available');
  await navigate(`${origin}/staff-auth.html?entry=choose-agency`);
  await wait('document.querySelector("#workspace-agency")');
  assert.equal((await api('/api/entry')).value.sharedPreview, true);
  const session = await signIn('caseworker');
  assert.equal(session.user.isOwner, false);
  assert.equal((await api('/api/development/agency', { agencyId: 'oregon-demo' })).status, 403);
  assert.equal((await api('/api/admin/staff')).status, 403);
  await assertPlatformAccessDenied();
  await navigate(`${origin}/caseworker.html`);
  await wait('document.querySelector(".queue-row")');
  assert.ok((await api('/api/cases')).status === 200);
  await responsive('Real hydrated caseworker');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await screenshot('live-development-caseworker-390');
  await checkStaffDestinations(browser, origin);
  const noticeJourney = await prepareNoticeJourney(
    browser, origin, api, developmentBrowserCase('california-demo', 'notice'),
  );
  const browserCase = developmentBrowserCase('california-demo');
  programAccess = await openInformationJourney(browser, origin, api, browserCase);
  // Simulate a browser run stopping immediately after request creation. Resume
  // through navigation and normal APIs, without clearing the pending request.
  const pendingRequests = (await api(`/api/program-cases/${browserCase.id}`)).value.informationRequests;
  assert.equal(pendingRequests.filter((item) => item.status === 'open').length, 1);
  assert.equal(developmentBrowserCase('california-demo').id, browserCase.id);
  programAccess = await openInformationJourney(browser, origin, api, browserCase);
  assert.deepEqual((await api(`/api/program-cases/${browserCase.id}`)).value.informationRequests, pendingRequests,
    'Resuming an interrupted browser run preserves its request without creating another');
  await respondToInformationJourney(browser, origin, programAccess);
  await verifyRenewalChangeJourney(browser, origin, programAccess);
  assert.equal(developmentBrowserCase('california-demo').id, browserCase.id,
    'Completed browser journey retains its registered case for the next run');
  console.log('PASS: registered development program case reused; interrupted information request resumed without duplication; information response, renewal draft and change-report staff review verified.');
  await signOut();

  let noticeAccess;
  for (const kind of ['administrator', 'agency-owner']) {
    const current = await signIn(kind);
    assert.equal(current.user.isOwner, kind === 'agency-owner');
    assert.equal((await api('/api/admin/staff')).status, 200);
    await assertPlatformAccessDenied();
    await navigate(`${origin}/staff-management.html`);
    await wait('document.querySelector("#create-form") && document.querySelector("#staff-page")?.hidden === false');
    await responsive(`Real hydrated ${kind}`);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await screenshot(`live-development-${kind}-390`);
    if (kind === 'administrator') await checkStaffDestinations(browser, origin, true);
    if (kind === 'administrator') {
      noticeAccess = await approveNoticeJourney(browser, origin, api, noticeJourney);
    }
    await signOut();
  }

  await selectAgency();
  await checkDirectoryWayfinding(browser, origin);
  for (const path of ['/partner.html', '/consent.html']) {
    await navigate(`${origin}${path}`);
    await wait('document.querySelector(".workspace-destinations")');
    await responsive(`Live public service ${path}`);
    await screenshot(`live-service-${path.slice(1, -5)}`);
  }
  const credentials = JSON.parse(readFileSync(join(resolve(process.env.DATA_DIRECTORY ?? 'data'),
    'development/california-demo/synthetic-access-codes.json'), 'utf8'));
  const applicant = credentials.applicants.find((item) => item.workflow === 'applicant-awaiting') ?? credentials.applicants[0];
  await navigate(`${origin}/apply.html`);
  await wait('document.querySelector("#application-number")');
  applicantCodeUsed = true;
  await evaluate(`(() => {
    document.querySelector('#application-number').value=${JSON.stringify(applicant.applicationNumber)};
    document.querySelector('#applicant-code').value=${JSON.stringify(applicant.code)};
    document.querySelector('#application-number').closest('form').requestSubmit();
  })()`);
  await wait('!document.querySelector("#applicant-code") && document.querySelector("main")');
  applicantCodeUsed = true;
  await responsive('Real hydrated applicant');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await screenshot('live-development-applicant-390');
  await signOut();
  await signInResident('resident-income');
  await signInResident('resident-program-case');
  // A prior signed-in identity's agency selection is not reused for this person-code journey.
  await selectAgency();
  await readNoticeAsResident(browser, origin, api, noticeAccess);
  assert.equal(browser.exceptions.length, 0, 'No browser runtime exceptions');
  console.log('PASS: live Clerk workflows cover staff/resident authentication and reject unauthenticated platform-owner access. Successful owner-console actions have a separate isolated browser regression; signed partner submissions have partner API integration tests. No real platform-owner identity was impersonated.');
} finally {
  try { await evaluate('window.Clerk?.user ? window.Clerk.signOut() : null'); } catch { /* browser may have navigated */ }
  await browser.close();
  if (applicantCodeUsed) {
    // Leave a usable one-time code for the operator after the test consumes one.
    execFileSync(process.execPath, ['scripts/hydrate-development.mjs', 'hydrate', '--agency', 'california-demo'],
      { stdio: 'ignore', timeout: 60_000 });
  }
}
