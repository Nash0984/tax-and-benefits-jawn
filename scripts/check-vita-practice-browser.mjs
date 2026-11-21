import assert from 'node:assert/strict';
import { clerkClient } from '@clerk/express';
import { browserDriver } from './browser/driver.js';
import { assertDevelopmentProvisioning, developmentAccount, developmentResidentAccount } from '../src/seed/developmentAccounts.js';

assertDevelopmentProvisioning();
const hostname = process.env.DEVELOPMENT_PREVIEW_HOST ?? process.env.REPLIT_DEV_DOMAIN;
assert.match(hostname ?? '', /^[a-z0-9.-]+$/);
const origin = `https://${hostname}`;
const agency = 'california-demo';
const sessions = [];
const button = (label, parent = 'document') => `[...(${parent}?.querySelectorAll('button') ?? [])].find(b => b.textContent.trim() === ${JSON.stringify(label)})`;
const actions = 'document.querySelector(".vita-actions")';
const load = (browser) => browser.evaluate(`(async () => {
  const response = await fetch('/api/vita/practice', { cache: 'no-store' });
  return { status: response.status, body: await response.json() };
})()`);

async function open(browser, path, ready) {
  const prior = await browser.evaluate('performance.timeOrigin');
  await browser.evaluate(`void location.assign(${JSON.stringify(`${origin}${path}`)})`);
  await browser.wait(`performance.timeOrigin !== ${prior} && location.pathname === ${JSON.stringify(path.split('?')[0])} && (${ready})`);
}

async function click(browser, label, parent) {
  const control = button(label, parent);
  await browser.wait(`${control} && !${control}.disabled`);
  await browser.evaluate(`${control}.click()`);
}

async function signIn(role, kind) {
  const browser = await browserDriver();
  sessions.push(browser);
  const resident = role === 'resident';
  const account = (resident ? developmentResidentAccount : developmentAccount)(agency, kind);
  const { data } = await clerkClient.users.getUserList({ externalId: [account.externalId], limit: 1 });
  const identity = data[0];
  assert.equal(identity?.privateMetadata?.[resident ? 'jawnDevelopmentResident' : 'jawnDevelopment']?.kind, kind);
  const ticket = await clerkClient.signInTokens.createSignInToken({ userId: identity.id, expiresInSeconds: 180 });
  await browser.navigate(`${origin}/sign-in`);
  await browser.wait('window.Clerk?.loaded && document.querySelector("#development-code:not(:disabled)")');
  await browser.evaluate(`(() => {
    document.querySelector('#development-sign-in').open = true;
    const input = document.querySelector('#development-code');
    input.value = ${JSON.stringify(ticket.token)}; input.form.requestSubmit();
  })()`);
  await browser.wait('location.pathname === "/" && window.Clerk?.user && document.querySelector(".workspace-intro h1")');
  await open(browser, '/staff-auth.html?entry=choose-agency', 'document.querySelector("#workspace-agency")');
  await browser.evaluate(`(() => {
    const agency = document.querySelector('#workspace-agency');
    agency.value = ${JSON.stringify(agency)}; agency.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await click(browser, 'Open selected agency');
  await browser.wait('!location.search && document.querySelector("[aria-labelledby=roles-heading]")');
  if (!resident) {
    await open(browser, '/caseworker.html', 'document.querySelector("#vita-practice-link:not([hidden])")');
    await browser.evaluate('document.querySelector("#vita-practice-link").click()');
    await browser.wait('location.pathname === "/vita-practice" && document.querySelector(".vita-role-strip")');
  } else {
    await open(browser, '/vita-practice', 'document.querySelector(".vita-role-strip")');
  }
  const response = await load(browser);
  assert.equal(response.status, 200, role);
  assert.equal(response.body.role, role);
  console.log(`Verified ${role} access with real Clerk sign-in.`);
  return browser;
}

async function select(browser, id) {
  await open(browser, '/vita-practice', 'document.querySelector(".vita-role-strip")');
  const loaded = `document.querySelector('.vita-case-id')?.textContent.includes('${id.slice(0, 8)}')`;
  const item = `[...document.querySelectorAll('.vita-case-option')].find(b => b.textContent.includes('${id.slice(0, 8)}'))`;
  await browser.wait(`${loaded} || ${item}`);
  if (!await browser.evaluate(loaded)) await browser.evaluate(`${item}.click()`);
}

async function move(browser, id, label, phase, confirm = false) {
  await click(browser, label, actions);
  if (confirm) {
    await browser.wait('document.querySelector(".vita-actions form > label input[type=checkbox]") === document.activeElement');
    if (label === 'Approve test review') {
      assert.equal(await browser.evaluate('document.querySelectorAll(".vita-actions fieldset input[type=checkbox]").length'), 3);
      await browser.evaluate('document.querySelectorAll(".vita-actions fieldset input[type=checkbox]").forEach(control => control.click())');
    }
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await click(browser, label, actions);
  }
  await browser.wait(`(async () => {
    const response = await fetch('/api/vita/practice', { cache: 'no-store' });
    const value = await response.json();
    return value.cases?.find(c => c.id === ${JSON.stringify(id)})?.phase === ${JSON.stringify(phase)};
  })()`);
}

try {
  const results = await Promise.allSettled([
    signIn('resident', process.argv[2] ?? 'resident-income'), signIn('preparer', 'caseworker'),
    signIn('reviewer', 'administrator'), signIn('coordinator', 'agency-owner'),
  ]);
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  const [resident, preparer, reviewer, coordinator] = results.map(({ value }) => value);
  await resident.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 870, deviceScaleFactor: 1, mobile: true });
  assert.ok(!(await load(resident)).body.cases.find((record) => record.mode === 'assisted'),
    'Use an agency test store without a prior assisted return; the check does not change an existing return.');
  await click(resident, 'Work with a volunteer preparer');
  await resident.wait('document.querySelector("[aria-current=step] strong")?.textContent === "Intake"');
  const { id } = (await load(resident)).body.cases.find((record) => record.mode === 'assisted');
  await move(resident, id, 'Confirm and send test intake', 'prep_ready', true);
  await select(preparer, id);
  await move(preparer, id, 'Send prepared record for review', 'review_ready', true);
  await select(reviewer, id);
  await move(reviewer, id, 'Approve test review', 'signature_requested', true);
  await select(resident, id);
  await move(resident, id, 'Confirm test signature', 'file_ready', true);
  await select(coordinator, id);
  await move(coordinator, id, 'Run test submission', 'transmitted', true);
  await move(coordinator, id, 'Record test rejection', 'rejected');
  await move(coordinator, id, 'Run test submission', 'transmitted', true);
  await move(coordinator, id, 'Record test acceptance', 'accepted');
  await select(resident, id);
  const checkbox = 'document.querySelector(".vita-benefits-referral input[type=checkbox]")';
  await resident.wait(checkbox);
  await resident.evaluate(`${checkbox}.click()`);
  await click(resident, 'Give screening permission');
  await click(resident, 'Run test screening');
  await resident.wait('document.querySelector("#vita-result-heading")');
  assert.match(await resident.evaluate('document.querySelector(".resident-vita-result").textContent'),
    /No eligibility decision, benefit application, tax filing, or appointment was made/);
  assert.deepEqual(await resident.evaluate(`[...document.querySelectorAll('.resident-vita-result a')]
    .map(link => link.getAttribute('href')).filter(url => url.includes('/programs/') || url.includes('/snap/state-directory'))`),
  ['/programs/?family=SNAP', 'https://www.fns.usda.gov/snap/state-directory']);
  for (const width of [390, 768, 1280]) {
    await resident.send('Emulation.setDeviceMetricsOverride', { width, height: 950, deviceScaleFactor: 1, mobile: width < 500 });
    await resident.wait(`innerWidth === ${width}`);
    assert.ok(await resident.evaluate(`document.documentElement.scrollWidth <= ${width + 1}`), `No overflow at ${width}px`);
  }
  await resident.evaluate('document.querySelector(".vita-benefits-referral").scrollIntoView({block:"start"})');
  await resident.screenshot('vita-practice-screening-result');
  await click(resident, 'Withdraw permission');
  await resident.wait('!document.querySelector("#vita-result-heading")');
  await resident.evaluate('window.scrollTo(0, 0)');
  await resident.screenshot('vita-practice-journey');
  for (const browser of sessions) assert.equal(browser.exceptions.length, 0);
  console.log('PASS: four real roles, local rejection/retry, acceptance, case-specific screening and withdrawal; keyboard confirmations and 390/768/1280px.');
} finally {
  await Promise.allSettled(sessions.map(async (browser) => {
    try { await browser.evaluate('window.Clerk?.user ? window.Clerk.signOut() : null'); }
    finally { await browser.close(); }
  }));
}
