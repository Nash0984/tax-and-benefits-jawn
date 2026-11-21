// Uses the regular Clerk development sign-in and the selected agency's test store.
// No credentials, personal information, or official applications are sent to agencies.
import assert from 'node:assert/strict';
import { clerkClient } from '@clerk/express';
import { browserDriver } from './browser/driver.js';
import { assertDevelopmentProvisioning, developmentAccount, developmentResidentAccount } from '../src/seed/developmentAccounts.js';

assertDevelopmentProvisioning();
const hostname = process.env.DEVELOPMENT_PREVIEW_HOST ?? process.env.REPLIT_DEV_DOMAIN;
assert.match(hostname ?? '', /^[a-z0-9.-]+$/);
const origin = `https://${hostname}`;
const scenarios = [
  ['delaware-demo', 'de', 3608],
  ['district-of-columbia-demo', 'dc', 3608],
  ['virginia-demo', 'va', 3608],
  ['washington-demo', 'wa', 3607],
  ['oregon-demo', 'or', 3607],
];
const subjects = process.argv.slice(2);
assert.ok(subjects.every((value) => scenarios.some(([id]) => value === id)), 'Choose an agency from the supported test scenarios.');
const browser = await browserDriver();
const { evaluate, navigate, wait, responsive } = browser;
const button = (name) => `[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(name)})`;
const click = async (name) => { const control = button(name); await wait(`${control} && !${control}.disabled`); await evaluate(`${control}.click()`); };
const api = (path, body) => evaluate(`(async () => {
  const response=await fetch(${JSON.stringify(path)}, ${JSON.stringify(body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : { cache: 'no-store' })});
  return { status: response.status, value: await response.json() };
})()`);
const interviewPath = '/api/resident/benefit-interview';
const setInput = (key, value) => evaluate(`(() => {
  const el=document.getElementById(${JSON.stringify(key)});
  const {set}=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value');
  set.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
})()`);

async function selectAgency(agency) {
  await navigate(`${origin}/staff-auth.html?entry=choose-agency`);
  await wait('document.querySelector("#workspace-agency")');
  await setInput('workspace-agency', agency);
  await click('Open selected agency');
  await wait('location.pathname === "/staff-auth.html" && document.querySelector("[aria-labelledby=roles-heading]")');
  assert.equal((await api('/api/entry')).value.currentAgencyId, agency);
}

async function signIn(account, marker) {
  if (await evaluate('location.pathname !== "/sign-in"')) await navigate(`${origin}/sign-in`);
  await wait('window.Clerk?.loaded && document.querySelector("#development-code")');
  const { data } = await clerkClient.users.getUserList({ externalId: [account.externalId], limit: 2 });
  assert.equal(data.length, 1, `Expected a provisioned ${account.kind} development identity`);
  assert.equal(data[0].privateMetadata?.[marker]?.kind, account.kind);
  assert.equal(data[0].privateMetadata?.[marker]?.agencyId, account.agencyId);
  const ticket = await clerkClient.signInTokens.createSignInToken({ userId: data[0].id, expiresInSeconds: 300 });
  await evaluate(`(() => {
    document.querySelector('#development-sign-in').open=true;
    const input=document.querySelector('#development-code');
    input.value=${JSON.stringify(ticket.token)};input.closest('form').requestSubmit();
  })()`);
  await wait('location.pathname === "/" && window.Clerk?.user && document.querySelector("#identity-heading")');
  assert.equal((await api('/api/entry')).value.clerkSignedIn, true);
}

async function signOut() {
  await navigate(`${origin}/staff-auth.html`);
  await wait('window.Clerk?.loaded');
  assert.equal((await api('/api/entry/signout', {})).status, 200);
  await evaluate('window.Clerk.signOut({ redirectUrl: "/sign-in" })');
  await wait('location.pathname === "/sign-in" && window.Clerk?.loaded && !window.Clerk.user');
}

async function fileAsResident(agency) {
  // This existing fictional resident can open its own membership in a different
  // test agency normally; records or links from California are not copied.
  await signIn(developmentResidentAccount('california-demo', 'resident-program-case'), 'jawnDevelopmentResident');
  await selectAgency(agency);
  await navigate(`${origin}/resident`);
  await wait('document.querySelector(".resident-setup-panel") || document.querySelector(".benefit-interview")');
  if (await evaluate('Boolean(document.querySelector(".resident-setup-panel"))')) {
    await evaluate('document.querySelector(".resident-setup-panel button").click()');
    await wait('document.querySelector(".benefit-interview")');
  }
  const before = (await api(interviewPath)).value;
  assert.ok(before.availablePrograms[0]?.authority.name, 'Expected active, dated test program');
  if (before.interview?.receipt) {
    assert.equal(before.interview.receipt.authorityReceipt, false);
    const filed = (await api(`/api/person/program-cases/${before.interview.receipt.cases[0].id}`)).value;
    assert.equal(filed.residentInterview.signedName, 'Example Resident', 'Do not use a case filed by another journey');
    return before.interview.receipt;
  }
  assert.ok(!before.interview, 'A prior draft exists; do not overwrite entered answers');
  await click('Start test application');
  await wait('document.getElementById("interview-firstName")');
  await setInput('interview-firstName', 'Example');
  await setInput('interview-lastName', 'Resident');
  await setInput('interview-county', 'Test County');
  await click('Save and exit');
  await wait(button('Continue test application'));
  await navigate(`${origin}/resident`);
  await click('Continue test application');
  assert.equal(await evaluate('document.querySelector("#interview-firstName").value'), 'Example');
  await click('Save and continue');
  await wait('document.getElementById("interview-householdSize")');
  await setInput('interview-householdSize', '2');
  await setInput('interview-children', '1');
  await click('Save and continue');
  await wait('document.getElementById("interview-employmentStatus")');
  await setInput('interview-employmentStatus', 'Employed');
  await setInput('interview-grossMonthlyIncome', '3608');
  await click('Save and continue');
  await wait('document.getElementById("interview-housingType")');
  await click('Save and continue');
  await wait('document.getElementById("interview-currentHealthInsurance")');
  await click('Save and continue');
  await wait('document.getElementById("authority-SNAP")');
  await responsive('SNAP program selection');
  await evaluate('document.querySelector("input[aria-describedby=authority-SNAP]").click()');
  await click('Save and continue');
  await wait('document.getElementById("interview-snapExpeditedLiquidResources")');
  await click('Save and continue');
  await wait('document.querySelector(".benefit-interview h3").textContent === "Documents"');
  await click('Save and continue');
  await wait('document.getElementById("benefit-interview-signature")');
  assert.match(await evaluate('document.querySelector(".benefit-interview-review").textContent'), /Nothing is sent there/);
  await setInput('benefit-interview-signature', 'Example Resident');
  await evaluate('document.querySelector(".benefit-interview-form input[type=checkbox]").click()');
  await click('Submit test application');
  await wait('document.querySelector(".benefit-interview-receipt")');
  const receipt = (await api(interviewPath)).value.interview.receipt;
  assert.equal(receipt.authorityReceipt, false);
  assert.equal(receipt.cases.length, 1);
  assert.equal((await api(`/api/program-cases/${receipt.cases[0].id}`)).status, 403);
  await evaluate('document.querySelector(".benefit-interview-receipt a").click()');
  await wait('document.querySelector("#case-content")?.textContent.includes("SNAP filing and income review")');
  return receipt;
}

try {
  let idInOtherAgency;
  for (const [agency, state, grossLimit] of scenarios.filter(([id]) => !subjects.length || subjects.includes(id))) {
    const { cases: [{ id, reference }] } = await fileAsResident(agency);
    await signOut();
    await signIn(developmentAccount(agency, 'caseworker'), 'jawnDevelopment');
    await selectAgency(agency);
    const session = (await api('/api/session')).value;
    assert.equal(session.agencyId, agency);
    assert.equal(session.user.role, 'caseworker');
    if (idInOtherAgency) assert.equal((await api(`/api/program-cases/${idInOtherAgency}`)).status, 404);
    idInOtherAgency = id;
    await navigate(`${origin}/program-cases.html`);
    await wait(`[...document.querySelectorAll('button')].some(x=>x.textContent.includes(${JSON.stringify(reference)}))`);
    await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent.includes(${JSON.stringify(reference)})).click()`);
    await wait(button('Review published income standards'));
    assert.equal(await evaluate('document.querySelector("input[name=jurisdictionSnapGrossLimit]").readOnly'), true);
    await responsive(`${state} staff income review`);
    await click('Review published income standards');
    await wait('document.querySelector("#case-content")?.textContent.includes("Staff reviewed the published gross-income standards")');
    const staffCase = (await api(`/api/program-cases/${id}`)).value;
    assert.equal(staffCase.programCode, `${state}_snap`);
    assert.equal(staffCase.intakePolicy.parameters.jurisdictionSnapGrossLimit, grossLimit);
    assert.deepEqual(staffCase.history[0].ruleChecks.map(({ met }) => met), [false, grossLimit === 3608]);
    assert.equal(staffCase.decision, null);
    assert.equal(staffCase.submissions.length, 0);
    console.log(`PASS ${agency}: real resident save/resume/file and staff queue/review, source scope, and no external submission.`);
    await signOut();
  }
  assert.deepEqual(browser.exceptions, []);
} finally {
  await browser.close();
}
