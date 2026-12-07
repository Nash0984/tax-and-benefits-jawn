// Synthetic fixture only: the verified Clerk identity boundary is supplied
// here, not in application code. No live login, email, SMS or case is used.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { build } from 'esbuild';
import { generateKeyPairSync } from 'node:crypto';
import { createWorkspacePreferences } from '../src/auth/workspacePreferences.js';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';
import { createAgencyRouter } from '../src/server/agencyRouter.js';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';
import { entryDestinations } from '../public/navigationDestinations.js';

const control = openPlatformDatabase(':memory:');
const preferences = createWorkspacePreferences({ db: control });
const platform = createPlatformOwner({ db: control });
const app = await startTestServer({ signedIn: false, multiAgency: true, neutralEntry: true,
  neutralHostnames: ['127.0.0.2'],
  workspacePreferences: preferences, platformOwner: platform, staffAuthMode: 'clerk', clock: () => new Date() });
const agencyRouter = createAgencyRouter({
  tenants: app.tenants.map((tenant) => ({ ...tenant, server: app.server })),
  neutralHostnames: ['localhost', '127.0.0.1', '127.0.0.2', '[::1]'],
  entryServer: app.server,
});
app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('tester', 'fixture').code }, 'user_First');
app.staff.linkClerkAccount({ code: app.staff.issueClerkLink('worker', 'fixture').code }, 'user_Second');
let identity = null;
let entryError = false;
let ledgerError = false;
let caseError = false;
let rulesError = false;
let ownerOptionsError = false;
let ownerGrantError = false;
let ownerGrantAttempts = 0;
const bundle = await build({
  stdin: { contents: `
    import React from 'react'; import { createRoot } from 'react-dom/client';
    import Entry from './frontend/WorkspaceEntry.jsx';
    import PartnerAccess from './frontend/PartnerAccess.jsx';
    window.__entryIdentity=await (await fetch('/fixture/identity')).json();
    export async function waitForStaffAuth(){}
    export async function signOutStaff(){await fetch('/api/entry/signout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});await fetch('/fixture/signout',{method:'POST'});location.href='/'}
    if(document.getElementById('staff-auth-root'))createRoot(document.getElementById('staff-auth-root')).render(
      location.pathname==='/partner-access'?React.createElement(PartnerAccess):React.createElement(Entry));
  `, resolveDir: process.cwd(), sourcefile: 'synthetic-entry-fixture.jsx', loader: 'jsx' },
  outfile: 'safe-entry-fixture.js',
  bundle: true, write: false, format: 'esm', target: 'es2022',
  plugins: [{ name: 'test-only-clerk-boundary', setup(builder) {
    builder.onResolve({ filter: /^@clerk\/react$/ }, () => ({ path: 'clerk-fixture', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
      export const useAuth=()=>({isLoaded:true,isSignedIn:!!window.__entryIdentity,userId:window.__entryIdentity});
      export const useUser=()=>({user:window.__entryIdentity?{fullName:window.__entryIdentity==='user_First'?'Synthetic Administrator':'Synthetic Reviewer'}:null});
      export const useClerk=()=>({signOut:async()=>{await fetch('/fixture/signout',{method:'POST'});location.href='/'}});
    `, loader: 'js' }));
  } }],
});
const fixture = createServer((request, response) => {
  request.staffClerkId = identity;
  if (request.url === '/api/platform/access' && request.method === 'POST') ownerGrantAttempts++;
  if ((ownerOptionsError && request.url === '/api/platform/session')
    || (ownerGrantError && request.url === '/api/platform/access')) {
    response.writeHead(503, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ message: 'Synthetic retryable owner-access failure' })); return;
  }
  if (request.url === '/fixture/identity') {
    response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(identity)); return;
  }
  if (request.url === '/fixture/signout') { identity = null; response.writeHead(200); response.end(); return; }
  if (request.url === '/auth-build/staff-auth.js') {
    const javascript = bundle.outputFiles.find((file) => file.path.endsWith('.js'));
    response.writeHead(200, { 'content-type': 'text/javascript' }); response.end(javascript.text); return;
  }
  if (request.url === '/auth-build/staff-auth.css') {
    const stylesheet = bundle.outputFiles.find((file) => file.path.endsWith('.css'));
    response.writeHead(200, { 'content-type': 'text/css' }); response.end(stylesheet.text); return;
  }
  if ((entryError && request.url === '/api/entry') || (ledgerError && request.url.includes('/ledger'))
    || (caseError && request.url === '/api/cases') || (rulesError && request.url === '/api/partner/rules')) {
    response.writeHead(503, { 'content-type': 'application/json' }); response.end(JSON.stringify({ message: 'Synthetic retryable failure' })); return;
  }
  if (request.method === 'GET' && new URL(request.url, 'http://fixture.local').pathname === '/partner-access') {
    request.url = '/staff-auth.html';
  }
  agencyRouter.emit('request', request, response);
});
await new Promise((resolve) => fixture.listen(0, '0.0.0.0', resolve));
const port = fixture.address().port;
const base = `http://127.0.0.1:${port}`;
const agency = `http://maryland-demo.localhost:${port}`;
const browser = await browserDriver();
const { navigate, evaluate, wait } = browser;
const click = async (label) => {
  const found = await evaluate(`(()=>{const button=[...document.querySelectorAll('button,a,summary')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!button)return false;button.click();return true})()`);
  assert.equal(found, true, `Control exists: ${label}`);
};
try {
  await navigate(base + '/');
  await wait("document.body.classList.contains('home-page')");
  assert.equal(await evaluate("document.querySelector('#workspace-agency')===null"), true, 'Anonymous visitors see the public landing page');
  await browser.responsive('Public landing page');
  await navigate(base + '/staff-auth.html');
  await wait("document.querySelector('#workspace-agency')");
  assert.equal(await evaluate("document.querySelector('#workspace-agency').value"), '');
  assert.equal(await evaluate("Boolean(document.querySelector('#roles-heading'))"), false);
  assert.equal(await evaluate('location.hostname'), '127.0.0.1');
  await browser.responsive('Neutral fresh entry');
  const ownerSetup = platform.issueSetup();
  platform.claim({ code: ownerSetup.code }, 'user_EntryOwner');
  identity = 'user_EntryOwner';
  await navigate(base + '/staff-auth.html');
  await wait("document.querySelector('#owner-start-heading')");
  assert.equal(await evaluate("document.querySelector('#workspace-agency').value"), '', 'Owner entry never chooses an agency');
  assert.equal(await evaluate("document.querySelector('.workspace-owner-start a').getAttribute('href')"), '/platform-owner.html');
  assert.equal(await evaluate("document.querySelector('.workspace-home').textContent.includes('owner elevation')"), false);
  await browser.responsive('Owner entry with direct console action');
  identity = null;
  await navigate(base + '/staff-auth.html');
  await wait("document.querySelector('#workspace-agency')");
  await browser.screenshot('safe-neutral-entry');
  entryError = true;
  await navigate(base + '/staff-auth.html');
  await wait("document.body.textContent.includes('Agency options unavailable')");
  await browser.responsive('Entry failure');
  entryError = false;
  await click('Try again');
  await wait("document.querySelector('#workspace-agency')");
  await evaluate("document.querySelector('#workspace-agency').value='synthetic-demo';document.querySelector('#workspace-agency').dispatchEvent(new Event('change',{bubbles:true}))");
  await wait("[...document.querySelectorAll('button')].some(b=>b.textContent==='Open selected agency')");
  await click('Open selected agency');
  await wait("location.hostname==='maryland-demo.localhost'&&document.querySelector('#roles-heading')");
  await browser.responsive('Agency role chooser');
  const expectedPublicDestinations = entryDestinations(null).map(({ href }) => href).sort();
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('[aria-label=\"Agency role actions\"] article a'), link => link.getAttribute('href')).sort()"),
    expectedPublicDestinations);
  identity = 'user_First';
  await navigate(agency + '/');
  await wait("document.body.textContent.includes('Synthetic Administrator')");
  await click('Open staff workspace');
  await wait("location.pathname==='/caseworker.html'&&document.querySelector('.queue-row')");
  await navigate(base + '/');
  await wait("document.body.textContent.includes('Resume Maryland')");
  await browser.responsive('Personal resume offer');
  identity = 'user_Second';
  await navigate(base + '/');
  await wait("document.querySelector('#workspace-agency')");
  assert.equal(await evaluate("document.body.textContent.includes('Resume Maryland')"), false);
  await click('Switch account');
  await wait("location.pathname==='/'&&document.body.classList.contains('home-page')");
  await navigate(base + '/staff-auth.html');
  await wait("document.querySelector('#identity-heading')?.textContent==='Signed out'");
  identity = 'user_First';
  app.db.prepare("UPDATE staff_users SET disabled_at='2026-11-01' WHERE username='tester'").run();
  await navigate(base + '/');
  await wait("document.body.textContent.includes('Your remembered agency is unavailable')");
  app.db.prepare("UPDATE staff_users SET disabled_at=NULL WHERE username='tester'").run();
  await navigate(agency + '/review.html');
  await wait("document.querySelector('#partner-administration')");
  await click('Register or suspend community partners');
  await wait("document.querySelector('#register-partner-id')");
  await browser.responsive('Partner administration empty and registration');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  await evaluate(`document.querySelector('#register-partner-id').value='browser-partner';document.querySelector('#register-partner-name').value='Synthetic Browser Organization';document.querySelector('#register-partner-type').value='volunteer_site';document.querySelector('#register-partner-key').value=${JSON.stringify(publicPem)};document.querySelector('#register-partner-verified').checked=true;document.querySelector('#register-partner-id').form.requestSubmit()`);
  await wait("document.body.textContent.includes('Partner registered.')");
  assert.equal(app.db.prepare("SELECT status FROM partners WHERE id='browser-partner'").get().status, 'approved');
  await browser.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  // Auto-accept only synthetic partner suspension confirmation.
  await evaluate("window.confirm=()=>true");
  await click('Suspend partner');
  await wait("document.body.textContent.includes('Restore partner')");
  await click('Restore partner');
  await wait("document.body.textContent.includes('Suspend partner')");
  const partnerInvitation = await evaluate(`(async()=>{
    const response=await fetch('/api/admin/partners/browser-partner/invitations',{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify({
        inviteEmail:'partnerworker@example.invalid',identityVerified:true})});
    return {status:response.status,json:await response.json()};
  })()`);
  assert.equal(partnerInvitation.status, 201);
  await click('Help a person manage partner consent');
  await evaluate("document.querySelector('#consent-access-person').value='browser-person';document.querySelector('#consent-access-verified').checked=true;document.querySelector('#consent-access-person').form.requestSubmit()");
  await wait("document.querySelector('#new-consent-code')");
  const code = await evaluate("document.querySelector('#new-consent-code').textContent");
  await click('Dismiss private code');
  assert.equal(await evaluate("document.querySelector('#new-consent-code')===null"), true);
  await navigate(agency + '/consent.html');
  await wait("document.querySelector('#person-id')");
  await browser.responsive('Person consent sign-in');
  await evaluate(`document.querySelector('#person-id').value='browser-person';document.querySelector('#code').value=${JSON.stringify(code)};document.querySelector('#person-id').form.requestSubmit()`);
  await wait("document.querySelector('#partner')");
  await evaluate("document.querySelector('#partner').value='browser-partner';document.querySelector('#partner').form.requestSubmit()");
  await wait("document.body.textContent.includes('Stop sharing')");
  await browser.responsive('Consent grant');
  await click('Stop sharing');
  await wait("document.body.textContent.includes('Share again')");
  await click('Share again');
  await wait("document.body.textContent.includes('Stop sharing')");
  await click('Sign out');
  await wait("document.querySelector('#person-id')");
  rulesError = true;
  identity = 'user_PartnerWorker';
  await navigate(agency + '/partner-access?agency=synthetic-demo');
  await wait("document.querySelector('#partner-access-name')");
  await evaluate(`(()=>{
    document.querySelector('#partner-access-name').value='Partner Worker';
    document.querySelector('#partner-access-code').value=${JSON.stringify(partnerInvitation.json.code)};
    document.querySelector('#partner-access-code').form.requestSubmit();
  })()`);
  await wait("document.body.textContent.includes('Your partner access for Synthetic Browser Organization is ready.')");
  await click('Open partner portal');
  await wait("location.pathname==='/partner.html'");
  await navigate(agency + '/partner.html');
  await wait("document.body.textContent.includes('Could not load the rules')");
  await browser.responsive('Partner rules failure');
  rulesError = false;
  await click('Retry loading rules');
  await wait("document.querySelector('#h-activity').options.length>0");
  await browser.responsive('Partner evidence entry');
  // Load a real synthetic private key through the browser helper, held only
  // in memory in this fixture, then submit through the real partner UI.
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  await evaluate(`(async()=>{const blob=new File([${JSON.stringify(privatePem)}],'synthetic.key',{type:'text/plain'});const transfer=new DataTransfer();transfer.items.add(blob);document.querySelector('#key-file').files=transfer.files;document.querySelector('#key-file').dispatchEvent(new Event('change'));})()`);
  await wait("document.body.textContent.includes('Organization key loaded in this tab')");
  await evaluate("document.querySelector('#partner-id').value='browser-partner';document.querySelector('#partner-id').dispatchEvent(new Event('input'));document.querySelector('#h-person').value='browser-person';document.querySelector('#h-month').value='2026-10';document.querySelector('#h-activity').value='volunteer';document.querySelector('#h-hours').value='82';document.querySelector('#h-person').form.requestSubmit()");
  await click('Approve every row that passes');
  await evaluate("document.querySelector('#confirm').checked=true;document.querySelector('#confirm').dispatchEvent(new Event('change'))");
  await click('Sign and submit 1 row for review');
  await wait("document.body.textContent.includes('Recorded for staff review')");
  await browser.responsive('Partner submission result');
  await click('Clear key and page entries');
  assert.equal(await evaluate("document.querySelector('#key-file').value"), '');
  identity = 'user_Second';
  ledgerError = true;
  await navigate(agency + '/review.html');
  await wait("document.querySelector('.queue-row')");
  await evaluate("document.querySelector('.queue-row').click()");
  await wait("document.body.textContent.includes('Retry ledger')");
  await browser.responsive('Reviewer ledger failure');
  ledgerError = false;
  await click('Retry ledger');
  await wait("!document.body.textContent.includes('Retry ledger')&&document.body.textContent.includes('Case ledger')");
  assert.equal(await evaluate("document.querySelector('#partner-administration')===null"), true, 'Reviewer has no administrator controls');
  await click('Approve');
  await wait("document.body.textContent.includes('Reviewed by')");
  await browser.responsive('Reviewer persisted decision');
  caseError = true;
  await navigate(agency + '/caseworker.html');
  await wait("document.querySelector('#case-feedback')?.textContent.includes('Synthetic retryable failure')");
  await browser.responsive('Caseworker queue recovery');
  caseError = false;
  await click('Reload saved case and queue');
  await wait("document.querySelector('.queue-row')");
  await evaluate("document.querySelector('.queue-row').click()");
  await wait("document.querySelector('#detail h1')");
  await browser.responsive('Caseworker detail');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await wait("document.querySelector('.workspace-navigation > summary')");
  assert.equal(await evaluate("!document.querySelector('.workspace-navigation').open"), true, 'Mobile navigation begins collapsed');
  assert.equal(await evaluate("document.querySelector('.banner-tools').hidden"), false, 'Sign-out and role controls remain available');
  await evaluate("document.querySelector('.workspace-navigation > summary').focus()");
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait("document.querySelector('.workspace-navigation').open===true");
  assert.equal(await evaluate("document.querySelector('.workspace-navigation').open"), true, 'Keyboard opens role navigation');
  await evaluate("document.querySelector('.workspace-destinations a').focus()");
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await wait("!document.querySelector('.workspace-navigation').open");
  assert.equal(await evaluate("document.activeElement === document.querySelector('.workspace-navigation > summary')"), true, 'Escape returns focus to the navigation control');
  await wait("document.querySelector('#queue-list').hidden===true");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.decision')).position"), 'static', 'Mobile decision controls do not cover the evidence');
  assert.equal(await evaluate("document.querySelector('.queue-toggle').getBoundingClientRect().right<=document.querySelector('.queue').getBoundingClientRect().right"), true, 'The queue action fits inside its card');
  await click('Show review queue');
  assert.equal(await evaluate("document.querySelector('#queue-list').hidden"), false);
  await evaluate("document.querySelector('.queue-row').click()");
  await wait("document.querySelector('#queue-list').hidden===true");
  assert.equal(await evaluate("document.querySelector('.queue-toggle').getAttribute('aria-expanded')"), 'false');
  await browser.screenshot('regression-caseworker-mobile-navigation');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await wait("document.querySelector('.banner-tools').hidden===false&&document.querySelector('#queue-list').hidden===false");
  const denied = await evaluate("(async()=> (await fetch('/api/admin/partners')).status)()");
  assert.equal(denied, 403);
  identity = 'user_EntryOwner';
  await navigate(base + '/');
  await wait("document.querySelector('#owner-start-heading')");
  await browser.responsive('Owner neutral entry');
  // A different loopback address exercises the hosted-link branch without DNS,
  // creating accounts in the running app, or weakening its authentication.
  const hostedPreview = `http://127.0.0.2:${port}`;
  ownerOptionsError = true;
  await navigate(hostedPreview + '/');
  await wait("document.body.textContent.includes('Agency access options unavailable')");
  ownerOptionsError = false;
  await click('Retry access options');
  await wait("document.querySelector('#owner-entry-reason option[value=\"case_review\"]')");
  assert.equal(await evaluate("document.querySelector('#workspace-agency').value"), '');
  assert.equal(await evaluate("document.querySelector('#owner-entry-reason').value"), '');
  assert.equal(await evaluate("fetch('/api/entry').then(r=>r.json()).then(e=>e.agencies.every(a=>a.url===null))"), true, 'No public domains configured on hosted entry');
  const beforeEntry = ownerGrantAttempts;
  await evaluate("document.querySelector('#workspace-agency').value='california-demo';document.querySelector('#workspace-agency').dispatchEvent(new Event('change',{bubbles:true}))");
  assert.equal(ownerGrantAttempts, beforeEntry, 'Choosing an agency never creates access automatically');
  assert.equal(await evaluate("document.body.textContent.includes('not available at this address')"), false, 'Missing public domains do not block the owner');
  await evaluate("document.querySelector('.owner-entry-form').requestSubmit()");
  await wait("document.activeElement.id==='owner-entry-reason'&&document.querySelector('#owner-entry-reason-error')");
  assert.equal(ownerGrantAttempts, beforeEntry, 'A reason is required before requesting owner access');
  await evaluate("document.querySelector('#owner-entry-reason').value='case_review';document.querySelector('#owner-entry-reason').dispatchEvent(new Event('change',{bubbles:true}))");
  for (const width of [390, 768, 1280]) {
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    await browser.screenshot(`regression-hosted-owner-entry-${width}`);
  }
  ownerGrantError = true;
  await click('Open agency cases');
  await wait("document.body.textContent.includes('Synthetic retryable owner-access failure')");
  assert.equal(await evaluate("document.querySelector('#workspace-agency').value"), 'california-demo', 'Retry keeps the chosen agency');
  assert.equal(await evaluate("document.querySelector('#owner-entry-reason').value"), 'case_review', 'Retry keeps the chosen reason');
  await browser.responsive('Hosted owner entry and retry');
  ownerGrantError = false;
  const beforeSuccessfulGrant = ownerGrantAttempts;
  await evaluate("const form=document.querySelector('.owner-entry-form');form.requestSubmit();form.requestSubmit()");
  await wait("location.pathname==='/caseworker.html'&&document.querySelector('#queue-list')");
  assert.equal(ownerGrantAttempts, beforeSuccessfulGrant + 1, 'Double submission creates one audited access grant');
  const ownerSession = await evaluate("fetch('/api/session').then(r=>r.json())");
  assert.equal(ownerSession.agencyId, 'california-demo');
  assert.equal(ownerSession.user.role, 'admin');
  await navigate(hostedPreview + '/');
  await wait("document.body.textContent.includes('Continue to agency cases')");
  await click('Continue to agency cases');
  await wait("location.pathname==='/caseworker.html'&&document.querySelector('#queue-list')");
  assert.equal(ownerGrantAttempts, beforeSuccessfulGrant + 1, 'Continuing active access does not request another grant');
  const endedAccess = await evaluate("fetch('/api/platform/exit',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>r.status)");
  assert.equal(endedAccess, 200);
  assert.equal(await evaluate("fetch('/api/cases').then(r=>r.status)"), 403, 'Ending access restores the agency boundary');
  await navigate(base + '/');
  await wait("document.querySelector('#workspace-agency')");
  identity = null;
  const destinations = await evaluate("fetch('/api/entry').then(response=>response.json()).then(result=>result.agencies)");
  assert.equal(destinations.length, 10, 'All configured agencies are listed');
  for (const destination of destinations) {
    assert.ok(destination.url, `${destination.displayName} has a local development destination`);
    const target = new URL(destination.url);
    assert.match(target.hostname, /\.localhost$/, `${destination.displayName} uses its exact local agency hostname`);
    await navigate(target.href);
    await wait("document.body.classList.contains('home-page')");
    assert.equal(await evaluate("document.querySelector('#workspace-agency')===null"),
      true, `${destination.displayName} keeps the public homepage separate from staff sign-in`);
    await navigate(new URL('/staff-auth.html', target).href);
    console.log('Agency sign-in route:', destination.agencyId,
      await evaluate("JSON.stringify({url:location.href,title:document.title,body:document.body.innerText.slice(0,300)})"));
    await wait("document.querySelector('#roles-heading')");
    assert.equal(await evaluate("document.querySelector('#roles-heading').textContent"), destination.displayName);
    const session = await evaluate("fetch('/api/session').then(response=>response.json())");
    assert.equal(session.agencyId, destination.agencyId, `${destination.displayName} resolves to its isolated agency`);
    assert.equal(session.agencyName, destination.displayName);
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('[aria-label=\"Agency role actions\"] article a'), link => link.getAttribute('href')).sort()"),
      expectedPublicDestinations);
    await navigate(new URL('/setup.html', target).href);
    await wait("document.querySelector('#setup-code')");
    assert.equal(await evaluate("document.body.textContent.includes('A public visitor cannot register without a private setup code.')"), true);
  }
  await navigate(`http://unconfigured.localhost:${port}/healthz`);
  await wait("document.body.textContent.includes('No agency site is mapped to this hostname.')");
  assert.equal(browser.exceptions.length, 0, browser.exceptions.join('\n'));
  console.log('PASS: neutral entry/retry/explicit agency navigation, ten exact local agency hosts, unknown-host denial, identity-specific restore/revocation/account switch, partner registration/suspension, private consent-code handoff, grant/revoke consent, signed evidence and human review, reviewer denial, case error recovery, owner non-elevation, hosted owner entry/retry/continue without public domains, labels/focus and 390/768/1280px.');
} finally {
  await browser.close();
  await new Promise((resolve) => fixture.close(resolve));
  await app.close();
  control.close();
}
