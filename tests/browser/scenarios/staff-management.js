// Browser workflow scenario; run through npm run test:browser.
// Uses isolated in-memory synthetic stores only. Local password authentication in this
// test-only gateway supplies the verified-identity boundary to the Clerk-mode router.
// This exercises the real UI, roles, persistence and one-time email invitations, NOT Clerk sign-in.
// No test route, identity override, or response adapter is installed in the running app.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer, TEST_PASSWORD } from '../../helpers/startTestServer.js';
import { appendAudit } from '../../../src/audit/auditLog.js';
import { chromiumPath } from '../../../scripts/browser/chromiumPath.js';
import { waitForCondition } from '../../../scripts/browser/waitForCondition.js';

const app = await startTestServer({ signedIn: false, staffAuthMode: 'clerk', clock: () => new Date() });
app.staff.assignOwner('tester', 'synthetic browser fixture');
for (const [username, identity] of [['tester', 'user_BrowserAdmin'], ['worker', 'user_BrowserWorker']]) {
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink(username, 'synthetic browser fixture').code }, identity);
}
for (let index = 0; index < 55; index++) {
  appendAudit(app.db, { actor: 'staff:1', event: 'staff.enabled', details: { username: 'worker' } });
}
let historyMode = 'normal';
let detailsMode = 'normal';
let historyRequests = 0;
const fixture = createServer(async (request, response) => {
  if (request.url.endsWith('/details') && detailsMode === 'error') {
    response.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify({ message: 'Synthetic save failure' }));
    return;
  }
  if (request.url.startsWith('/api/admin/staff/history')) {
    historyRequests++;
    if (historyMode !== 'normal') {
      response.writeHead(historyMode === 'error' ? 503 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify(historyMode === 'error'
        ? { message: 'Synthetic failure' }
        : { history: [], nextBefore: null }));
      return;
    }
  }
  if (request.url === '/api/auth/signin') {
    try {
      let body = '';
      for await (const chunk of request) body += chunk;
      const input = JSON.parse(body);
      const result = app.staff.signIn(input.username, input.password);
      response.writeHead(200, { 'content-type': 'application/json', 'set-cookie': `browser_fixture=${result.token}; HttpOnly; SameSite=Strict; Path=/` });
      response.end(JSON.stringify({ user: result.user }));
    } catch {
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ message: 'Synthetic sign-in failed.' }));
    }
    return;
  }
  const token = /(?:^|; )browser_fixture=([^;]+)/.exec(request.headers.cookie || '')?.[1];
  const localUser = app.staff.userForToken(token);
  const row = localUser && app.db.prepare('SELECT clerk_user_id FROM staff_users WHERE id = ?').get(localUser.id);
  request.staffClerkId = row?.clerk_user_id ?? null;
  if (request.url === '/api/session') {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify({
      agencyName: 'Synthetic Browser Agency', agencyId: 'synthetic-demo',
      user: app.staff.userForClerkId(request.staffClerkId),
      // The browser fixture authenticates locally; do not load external Clerk JS.
      staffAuthProvider: 'local', ownerSetupRequired: false,
    }));
    return;
  }
  app.server.emit('request', request, response);
});
await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${fixture.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'staff-browser-'));
const browser = spawn(chromiumPath(), [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });
let socket;
const exceptions = [];
try {
  let debugPort;
  for (let attempt = 0; attempt < 300; attempt++) {
    try { debugPort = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await delay(50); }
  }
  if (!debugPort) throw new Error('Chromium did not start.');
  const page = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = (event) => {
    const value = JSON.parse(event.data);
    if (value.id) {
      const call = pending.get(value.id);
      if (call) {
        pending.delete(value.id);
        clearTimeout(call.timer);
        if (value.error) call.reject(new Error(value.error.message)); else call.resolve(value.result);
      }
    } else if (value.method === 'Runtime.exceptionThrown') {
      // Do not log arbitrary browser objects or credential-bearing DOM content.
      exceptions.push(value.params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const value = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (value.exceptionDetails) throw new Error('Browser evaluation failed.');
    return value.result?.value;
  };
  const wait = (expression) => waitForCondition(evaluate, expression).catch(async (error) => {
    console.error(await evaluate(`({path:location.pathname,title:document.title,headings:[...document.querySelectorAll('h1,h2')].map(el=>el.textContent),body:document.body.textContent.slice(0,800),notice:document.querySelector('#page-notice')?.textContent,status:document.querySelector('#create-status')?.textContent,invalid:Array.from(document.querySelectorAll('#create-form :invalid')).map(el=>el.id),busy:document.querySelector('#create-submit')?.disabled})`));
    throw error;
  });
  const key = async (key, code, windowsVirtualKeyCode) => {
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown', key, code, windowsVirtualKeyCode,
      ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}),
    });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  };
  const rowFor = `Array.from(document.querySelectorAll('.staff-row')).find(row=>row.textContent.includes('@browserworker'))`;
  const expectedOrigin = JSON.stringify(new URL(baseUrl).origin);
  await send('Page.enable');
  await send('Runtime.enable');
  // The SAST analyzer flags the final navigation sink; verify an external URL is
  // rejected by the allow-list before credentials are submitted.
  await send('Page.navigate', { url: `${baseUrl}/signin.html?next=%2F%2Fevil.example` });
  await wait("!!document.querySelector('#username')");
  await evaluate(`document.querySelector('#username').value='tester';document.querySelector('#password').value=${JSON.stringify(TEST_PASSWORD)};document.querySelector('form').requestSubmit();`);
  await wait(`window.location.origin===${expectedOrigin} && document.querySelector('#username')===null`);
  assert.equal(await evaluate(`window.location.origin===${expectedOrigin}`), true);
  // The Clerk-mode test fixture cannot mirror local password auth into its
  // separate identity provider. After the explicit fixture sign-in, exercise
  // the real agency screen with its authenticated local session cookie.
  await send('Page.navigate', { url: `${baseUrl}/caseworker.html` });
  await wait("!!document.querySelector('.queue-row')");
  await key('Tab', 'Tab', 9);
  assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true, 'Case management exposes a skip link');
  await key('Enter', 'Enter', 13);
  assert.equal(await evaluate("document.activeElement.id"), 'detail', 'The case-management skip link focuses the main record area');
  assert.equal(await evaluate(`window.location.origin === ${JSON.stringify(new URL(baseUrl).origin)}`), true);
  assert.equal(await evaluate("window.location.pathname === '/caseworker.html'"), true);
  assert.equal(await evaluate("!document.querySelector('#staff-management-link').hidden"), true);
  await evaluate("document.querySelector('#staff-management-link').click()");
  await wait("document.querySelectorAll('.staff-row').length === 2");
  await key('Tab', 'Tab', 9);
  assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true, 'Staff management exposes a skip link');
  await key('Enter', 'Enter', 13);
  assert.equal(await evaluate("document.activeElement.id"), 'staff-page', 'The staff-management skip link focuses its main content');
  await wait("document.querySelectorAll('.staff-history-entry').length === 50");
  await evaluate("document.querySelectorAll('#staff-page details:not([open]) > summary').forEach((summary) => summary.click())");
  await evaluate("Array.from(document.querySelectorAll('#staff-history button')).find(b=>b.textContent==='Load older entries').focus()");
  await key('Enter', 'Enter', 13);
  await wait("document.querySelectorAll('.staff-history-entry').length > 50");
  assert.equal(await evaluate("document.activeElement.classList.contains('staff-history-entry')"), true);
  assert.equal(await evaluate("document.querySelector('.staff-history-entry time').dateTime.endsWith('Z')"), true);
  historyMode = 'error';
  await evaluate("document.querySelector('#refresh-staff-history').click()");
  await wait("!!document.querySelector('.staff-history-error')");
  historyMode = 'normal';
  await evaluate("document.querySelector('.staff-history-error button').focus()");
  await key('Enter', 'Enter', 13);
  await wait("document.querySelectorAll('.staff-history-entry').length === 50 && !document.querySelector('.staff-history-error')");
  assert.equal(await evaluate("document.activeElement.id"), 'refresh-staff-history');
  historyMode = 'empty';
  await evaluate("document.querySelector('#refresh-staff-history').click()");
  await wait("!!document.querySelector('.staff-history-empty')");
  historyMode = 'normal';
  await evaluate("document.querySelector('#refresh-staff-history').click()");
  await wait("document.querySelectorAll('.staff-history-entry').length === 50");
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.staff-row')).find(row=>row.textContent.includes('@tester')).textContent.includes('Owner')"), true);
  assert.equal(
    await evaluate("Array.from(document.querySelectorAll('.staff-row')).find(row=>row.textContent.includes('@tester')).querySelector('.staff-row-actions').querySelectorAll('button').length"),
    1,
    'Agency owners retain account editing but do not get disable or invitation actions',
  );
  await evaluate("document.querySelector('#edit-staff-tester').click()");
  assert.equal(await evaluate("document.activeElement.id"), 'edit-name-tester');
  assert.equal(await evaluate("document.querySelector('#edit-role-tester').disabled"), true);
  await evaluate("document.querySelector('#edit-name-tester').value='Corrected Owner';document.querySelector('#edit-name-tester').dispatchEvent(new Event('input'));document.querySelector('#edit-name-tester').form.requestSubmit()");
  await wait("document.querySelector('#staff-actor').textContent.includes('Corrected Owner')");
  await wait("!document.querySelector('#create-submit').disabled");
  assert.equal(app.staff.userForClerkId('user_BrowserAdmin').isOwner, true);
  await evaluate("document.querySelector('#username').value='browserworker';document.querySelector('#displayName').value='Synthetic Browser Worker';document.querySelector('#inviteEmail').value='browserworker@example.invalid';document.querySelector('#create-form').requestSubmit();");
  assert.equal(app.staff.countUsers(), 2, 'Unchecked identity verification must prevent creation');
  await evaluate("document.querySelector('#identityVerified').focus()");
  await key(' ', 'Space', 32);
  assert.equal(await evaluate("document.querySelector('#identityVerified').checked"), true);
  assert.equal(await evaluate("getComputedStyle(document.activeElement).outlineStyle !== 'none'"), true);
  await key('Tab', 'Tab', 9);
  assert.equal(await evaluate("document.activeElement.id"), 'create-submit');
  historyMode = 'error';
  await key('Enter', 'Enter', 13);
  await wait("document.querySelector('#create-status').textContent.includes('emailed')");
  await wait("!!document.querySelector('.staff-history-error')");
  historyMode = 'normal';
  const firstInviteCode = app.sentStaffInvites.at(-1).code;
  assert.equal(await evaluate(`document.body.textContent.includes(${JSON.stringify(firstInviteCode)})`), false, 'Invitation codes must never appear in the staff page.');
  await evaluate(`${rowFor}.querySelector('#invite-staff-browserworker').click()`);
  await evaluate("document.querySelector('#invite-email-browserworker').value='browserworker@example.invalid';document.querySelector('#invite-confirm-browserworker').checked=true;document.querySelector('#invite-email-browserworker').form.requestSubmit()");
  await wait("document.querySelector('#page-notice').textContent.includes('Invitation sent')");
  const replacementCode = app.sentStaffInvites.at(-1).code;
  assert.notEqual(replacementCode, firstInviteCode);
  assert.equal(await evaluate(`document.body.textContent.includes(${JSON.stringify(replacementCode)})`), false);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM staff_clerk_links').get().n, 1);
  await send('Page.reload');
  await wait("document.querySelectorAll('.staff-row').length === 3");
  assert.equal(await evaluate(`document.body.textContent.includes(${JSON.stringify(replacementCode)})`), false);
  await evaluate(`Array.from(${rowFor}.querySelectorAll('button')).find(b=>b.textContent==='Disable staff').click()`);
  assert.equal(await evaluate("document.activeElement.textContent"), 'Confirm disable');
  await key('Enter', 'Enter', 13);
  await wait(`${rowFor}?.textContent.includes('Disabled')`);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM staff_clerk_links').get().n, 0);
  await evaluate("document.querySelector('#edit-staff-browserworker').click()");
  await evaluate("document.querySelector('#edit-name-browserworker').value='Disabled Corrected Staff';document.querySelector('#edit-name-browserworker').dispatchEvent(new Event('input'));document.querySelector('#edit-name-browserworker').form.requestSubmit()");
  await wait(`${rowFor}?.textContent.includes('Disabled Corrected Staff') && !document.querySelector('#create-submit').disabled`);
  assert.equal(app.staff.listUsers().find((user) => user.username === 'browserworker').disabled, true);
  await evaluate(`Array.from(${rowFor}.querySelectorAll('button')).find(b=>b.textContent==='Enable staff').click()`);
  await wait(`${rowFor}?.textContent.includes('Enabled') && !document.querySelector('#create-submit').disabled`);
  assert.equal(app.staff.listUsers().find((user) => user.username === 'browserworker').linkExpiresAt, null);
  await wait("document.querySelector('.staff-history-entry')?.textContent.includes('Staff access enabled')");
  assert.equal(await evaluate("document.querySelector('#staff-history').textContent.includes('browserworker')"), true);
  // Cancel is non-mutating and returns keyboard focus to the edit action.
  await evaluate("document.querySelector('#edit-staff-browserworker').click();document.querySelector('#edit-name-browserworker').value='Discard this';document.querySelector('#edit-name-browserworker').dispatchEvent(new Event('input'));Array.from(document.querySelector('#edit-name-browserworker').form.querySelectorAll('button')).find(b=>b.textContent==='Cancel').click()");
  assert.equal(await evaluate("document.activeElement.id"), 'edit-staff-browserworker');
  assert.equal(app.staff.listUsers().find((user) => user.username === 'browserworker').displayName, 'Disabled Corrected Staff');
  await evaluate("document.querySelector('#edit-staff-browserworker').click();document.querySelector('#edit-name-browserworker').value='Retained Edit';document.querySelector('#edit-name-browserworker').dispatchEvent(new Event('input'));document.querySelector('#edit-role-browserworker').value='admin';document.querySelector('#edit-role-browserworker').dispatchEvent(new Event('change'));document.querySelector('#edit-name-browserworker').form.requestSubmit()");
  assert.equal(app.staff.listUsers().find((user) => user.username === 'browserworker').role, 'caseworker', 'Unchecked role confirmation must block saving');
  assert.equal(await evaluate("document.querySelector('#edit-name-browserworker').value"), 'Retained Edit');
  detailsMode = 'error';
  await evaluate("document.querySelector('#edit-name-browserworker').form.querySelector('input[type=checkbox]').click();document.querySelector('#edit-name-browserworker').form.requestSubmit()");
  await wait("document.querySelector('#page-notice').textContent.includes('Synthetic save failure') && !document.querySelector('#create-submit').disabled");
  assert.equal(await evaluate("document.querySelector('#edit-name-browserworker').value"), 'Retained Edit');
  assert.equal(await evaluate("document.querySelector('#edit-role-browserworker').value"), 'admin');
  detailsMode = 'normal';
  await evaluate("document.querySelector('#edit-name-browserworker').form.requestSubmit()");
  await wait(`${rowFor}?.textContent.includes('Retained Edit') && !document.querySelector('#create-submit').disabled`);
  assert.equal(app.staff.listUsers().find((user) => user.username === 'browserworker').role, 'admin');
  await wait("document.querySelector('.staff-history-entry')?.textContent.includes('Staff details or role updated')");
  await evaluate("document.querySelector('#edit-staff-browserworker').click()");
  await mkdir('generated-artifacts', { recursive: true });
  for (const width of [390, 768, 820, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await delay(100);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `Page overflow at ${width}px`);
    assert.equal(await evaluate("Array.from(document.querySelectorAll('input,select')).filter(el=>!el.labels?.length && !el.getAttribute('aria-label')).length"), 0);
    await evaluate("document.querySelector('#edit-name-browserworker').scrollIntoView()");
    const editImage = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: false });
    await writeFile(`generated-artifacts/staff-edit-${width}.jpg`, Buffer.from(editImage.data, 'base64'));
    await evaluate("document.querySelector('#history-heading').scrollIntoView()");
    assert.equal(await evaluate("Array.from(document.querySelectorAll('.staff-history-field')).every(el=>el.scrollWidth<=el.clientWidth)"), true, `History content overflow at ${width}px`);
    const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: false });
    await writeFile(`generated-artifacts/staff-management-${width}.jpg`, Buffer.from(image.data, 'base64'));
  }
  // Promote a linked worker, then verify the self-demotion confirmation and immediate restricted screen.
  await evaluate("Array.from(document.querySelector('#edit-name-browserworker').form.querySelectorAll('button')).find(b=>b.textContent==='Cancel').click();document.querySelector('#edit-staff-worker').click();document.querySelector('#edit-role-worker').value='admin';document.querySelector('#edit-role-worker').dispatchEvent(new Event('change'));document.querySelector('#edit-name-worker').form.querySelector('input[type=checkbox]').click();document.querySelector('#edit-name-worker').form.requestSubmit()");
  await wait("!document.querySelector('#edit-name-worker') && !document.querySelector('#create-submit').disabled");
  assert.equal(app.staff.userForClerkId('user_BrowserWorker').role, 'admin');
  await evaluate(`fetch('/api/auth/signin',{method:'POST',body:JSON.stringify({username:'worker',password:${JSON.stringify(TEST_PASSWORD)}})}).then(()=>location.reload())`);
  await wait("document.querySelectorAll('.staff-row').length === 3 && !document.querySelector('#create-submit').disabled");
  await wait("document.querySelectorAll('.staff-history-entry').length === 50");
  await evaluate("document.querySelector('#edit-staff-worker').click();document.querySelector('#edit-role-worker').value='caseworker';document.querySelector('#edit-role-worker').dispatchEvent(new Event('change'))");
  assert.equal(await evaluate("document.querySelector('#edit-name-worker').form.textContent.includes('I will lose staff-management access')"), true);
  const beforeDemotion = historyRequests;
  await evaluate("document.querySelector('#edit-name-worker').form.querySelector('input[type=checkbox]').click();document.querySelector('#edit-name-worker').form.requestSubmit()");
  await wait("document.querySelector('.staff-role-block')?.textContent.includes('Your role is now caseworker')");
  assert.equal(await evaluate("document.activeElement.id"), 'staff-restricted');
  assert.equal(await evaluate("document.querySelectorAll('#create-form,.staff-row,#staff-history').length"), 0);
  assert.equal(historyRequests, beforeDemotion, 'Self-demotion must not request privileged history');
  assert.equal(app.staff.userForClerkId('user_BrowserWorker').role, 'caseworker');
  // Sign in with a different synthetic account, exercising the actual restricted UI.
  const beforeCaseworker = historyRequests;
  await evaluate(`fetch('/api/auth/signin',{method:'POST',body:JSON.stringify({username:'worker',password:${JSON.stringify(TEST_PASSWORD)}})}).then(()=>location.reload())`);
  await wait("document.querySelector('.staff-role-block')?.textContent.includes('caseworker')");
  assert.equal(await evaluate("document.querySelectorAll('#create-form,.staff-row').length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('#staff-history,.staff-history-entry').length"), 0);
  assert.equal(historyRequests, beforeCaseworker, 'Caseworker page must not request history');
  assert.equal(exceptions.length, 0, 'No uncaught browser errors');
  console.log('Staff UI passed: name/role editing, cancel, failed-save retry, role confirmation, owner protection, disabled edits, self-demotion, staff operations, history states, code preservation, keyboard focus, labels, and 390/768/820/1280px layouts. Clerk sign-in itself was not tested.');
} finally {
  socket?.close();
  browser.kill('SIGTERM');
  await new Promise((resolve) => fixture.close(resolve));
  await app.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
