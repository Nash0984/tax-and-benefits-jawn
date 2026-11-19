// Exercises real Clerk development identities and agency-local resident records.
// Uses only seeded fictional data; it never submits an official application.
import assert from 'node:assert/strict';
import { clerkClient } from '@clerk/express';
import { browserDriver } from './browser/driver.js';
import {
  assertDevelopmentProvisioning,
  developmentResidentAccount,
} from '../src/seed/developmentAccounts.js';

assertDevelopmentProvisioning();
const hostname = process.env.DEVELOPMENT_PREVIEW_HOST ?? process.env.REPLIT_DEV_DOMAIN;
assert.match(hostname ?? '', /^[a-z0-9.-]+$/);
const origin = `https://${hostname}`;
const browser = await browserDriver();
const { evaluate, navigate, wait, responsive, screenshot, send } = browser;
const api = (path) =>
  evaluate(`(async () => {
  const response=await fetch(${JSON.stringify(path)}, {credentials:'include',cache:'no-store'});
  let value;try{value=await response.json();}catch{}return {status:response.status,value};
})()`);

async function selectAgency() {
  await navigate(`${origin}/staff-auth.html?entry=choose-agency`);
  await wait('window.Clerk?.loaded && document.querySelector("#workspace-agency")');
  await evaluate(`(() => {
    const select=document.querySelector('#workspace-agency');
    select.value='california-demo';select.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await wait(`[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Open selected agency')`);
  await evaluate("[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Open selected agency').click()");
  await wait('location.pathname === "/staff-auth.html" && document.querySelector("[aria-labelledby=roles-heading]")');
  assert.equal((await api('/api/entry')).value.currentAgencyId, 'california-demo');
}

async function signInResident(kind) {
  if (await evaluate('location.pathname !== "/sign-in"')) await navigate(`${origin}/sign-in`);
  await wait('window.Clerk?.loaded && document.querySelector("#development-code")');
  const account = developmentResidentAccount('california-demo', kind);
  const identities = await clerkClient.users.getUserList({
    externalId: [account.externalId],
    limit: 1,
  });
  const identity = identities.data[0];
  assert.equal(identity?.privateMetadata?.jawnDevelopmentResident?.agencyId, 'california-demo');
  assert.equal(identity?.privateMetadata?.jawnDevelopmentResident?.kind, kind);
  const ticket = await clerkClient.signInTokens.createSignInToken({
    userId: identity.id,
    expiresInSeconds: 300,
  });
  await evaluate(`(() => {
    document.querySelector('#development-sign-in').open=true;
    const input=document.querySelector('#development-code');
    input.value=${JSON.stringify(ticket.token)};input.closest('form').requestSubmit();
  })()`);
  await wait(`location.pathname === "/" && window.Clerk?.user
    && document.querySelector("#identity-heading")?.textContent.trim() !== "Signed out"
    && ["Choose your agency", "Your agency services"].includes(
      document.querySelector(".workspace-intro h1")?.textContent.trim()
    )`);
  assert.equal(await evaluate('location.pathname'), '/', 'resident sign-in must stay at root');
  const rootEntry = await api('/api/entry');
  assert.equal(rootEntry.status, 200);
  assert.equal(rootEntry.value.clerkSignedIn, true);
  assert.equal(rootEntry.value.membership, null);
  assert.equal(rootEntry.value.isPlatformOwner, false);
  assert.equal(await evaluate('document.querySelector("#owner-start-heading") === null'), true);
  assert.equal(await evaluate("document.querySelector('a[href=\"/caseworker.html\"]') === null"), true);
  // Preview agency selection belongs to the current signed-in subject.
  await selectAgency();
  await navigate(`${origin}/`);
  await wait(`location.pathname === "/" && document.querySelector("#roles-heading")
    && document.querySelector("#resident-entry-heading")?.textContent.trim() === "Your applications"`);
  const scopedEntry = await api('/api/entry');
  assert.equal(scopedEntry.value.currentAgencyId, 'california-demo');
  assert.equal(scopedEntry.value.membership, null);
  assert.equal(scopedEntry.value.isPlatformOwner, false);
  assert.equal(await evaluate("document.querySelector('a[href=\"/resident\"]') !== null"), true);
  for (const href of ['/caseworker.html', '/program-cases.html', '/support.html', '/staff-management.html']) {
    assert.equal(
      await evaluate(`document.querySelector('a[href=${JSON.stringify(href)}]') === null`),
      true,
      `resident root must not offer ${href}`,
    );
  }
  assert.equal(await evaluate("fetch('/api/cases').then(r=>r.status)"), 403);
  assert.equal(await evaluate("fetch('/api/admin/staff').then(r=>r.status)"), 403);
  assert.equal(await evaluate(`fetch('/api/platform/access', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agencyId: 'california-demo', reasonCode: 'case_review' }),
  }).then(r=>r.status)`), 403);
  const staffSession = await api('/api/session');
  assert.equal(staffSession.status, 200);
  assert.equal(staffSession.value.user, null, 'resident identity has no staff grant');
  assert.equal(
    staffSession.value.isPlatformOwner,
    false,
    'resident identity has no platform-owner grant',
  );

  await navigate(`${origin}/resident`);
  await wait(
    'document.querySelector(".resident-workspace h1")?.textContent === "Your applications"',
  );
  const workspace = await api('/api/resident/workspace');
  assert.equal(workspace.status, 200);
  assert.equal(workspace.value.account.agencyId, 'california-demo');
  assert.equal(workspace.value.applications.length, 1);
  const application = workspace.value.applications[0];
  assert.equal(application.kind, kind === 'resident-income' ? 'income' : 'program-case');
  assert.equal(await evaluate('document.querySelector(".resident-app-card") !== null'), true);
  assert.equal(
    await evaluate('document.querySelector(".resident-link-form input[name=code]")?.type'),
    'password',
  );

  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await screenshot(`resident-${kind}-1280`);
  await responsive(`Real Clerk ${kind} workspace`);
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await screenshot(`resident-${kind}-390`);
  await navigate(`${origin}/resident`);
  await wait('document.querySelector(".resident-app-card")');
  const resumed = await api('/api/resident/workspace');
  assert.equal(
    resumed.value.applications[0].id,
    application.id,
    'linked record resumes after reload',
  );
  assert.equal(resumed.value.applications[0].kind, application.kind);

  if (kind === 'resident-income') {
    const consentStatus = application.consentStatus;
    assert.ok(['active', 'not_recorded', 'withdrawn'].includes(consentStatus));
    await navigate(`${origin}${application.continueUrl}`);
    await wait(
      'document.querySelector("#applicant-sign-out")?.textContent === "Return to your applications" && !document.querySelector("#applicant-code")',
    );
    assert.equal(
      await evaluate('document.querySelector("#applicant-sign-out").textContent'),
      'Return to your applications',
    );
    await evaluate('document.querySelector("#applicant-sign-out").click()');
    await wait('location.pathname === "/resident"');
    await wait('document.querySelector(".resident-app-card")');
  } else {
    await navigate(`${origin}${application.continueUrl}`);
    await wait(
      'document.body.classList.contains("pc-applicant") && document.querySelector("#case-content").textContent.length > 0 && !document.querySelector("#sign-out").hidden',
    );
    assert.equal(
      await evaluate('document.querySelector("#sign-out").textContent'),
      'Return to your applications',
    );
    assert.equal(
      await api(`/api/person/program-cases/${encodeURIComponent(application.id)}`).then(
        (result) => result.status,
      ),
      200,
    );
    await evaluate('document.querySelector("#sign-out").click()');
    await wait('location.pathname === "/resident"');
    await wait('document.querySelector(".resident-app-card")');
  }

  await navigate(`${origin}/resident/account`);
  await wait('document.querySelector("#resident-identity-heading")');
  assert.equal(
    await evaluate('document.body.textContent.includes("Manage profile and security")'),
    true,
  );
  await responsive(`Real Clerk ${kind} account controls`);
  await evaluate(
    `[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Sign out of this session')).click()`,
  );
  await wait('location.pathname === "/sign-in" && window.Clerk?.loaded && !window.Clerk.user');
}

try {
  await navigate(`${origin}/sign-up`);
  await wait('window.Clerk?.loaded && document.body.textContent.includes("Create your account")');
  assert.equal(
    await evaluate('Boolean(document.querySelector("form input"))'),
    true,
    'actual Clerk sign-up form is available',
  );
  await signInResident('resident-income');
  await signInResident('resident-program-case');
  assert.equal(browser.exceptions.length, 0, 'no browser runtime exceptions');
  console.log(
    'PASS: real Clerk sign-up screen and resident sign-in, agency-specific income and Medicaid workspaces, reload/resume, legacy-case continuation, account/session controls, and 390/768/1280px responsive keyboard checks.',
  );
} finally {
  try {
    await evaluate('window.Clerk?.user ? window.Clerk.signOut() : null');
  } catch {
    /* Browser may have navigated. */
  }
  await browser.close();
}
