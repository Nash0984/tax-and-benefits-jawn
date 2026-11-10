// Optional browser regression: node scripts/check-staff-management-browser.js
// Uses isolated in-memory synthetic stores only. Local password authentication in this
// test-only gateway supplies the verified-identity boundary to the Clerk-mode router.
// This exercises the real UI, roles, persistence and link-code APIs, NOT Clerk sign-in.
// No test route, identity override, or response adapter is installed in the running app.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer, TEST_PASSWORD } from '../tests/helpers/startTestServer.js';
import { appendAudit } from '../src/audit/auditLog.js';

const app = await startTestServer({ signedIn: false, staffAuthMode: 'clerk', clock: () => new Date() });
app.staff.assignOwner('tester', 'synthetic browser fixture');
for (const [username, identity] of [['tester', 'user_BrowserAdmin'], ['worker', 'user_BrowserWorker']]) {
  app.staff.linkClerkAccount({ code: app.staff.issueClerkLink(username, 'synthetic browser fixture').code }, identity);
}
for (let index = 0; index < 55; index++) {
  appendAudit(app.db, { actor: 'staff:1', event: 'staff.enabled', details: { username: 'worker' } });
}
let historyMode = 'normal';
let historyRequests = 0;
const fixture = createServer(async (request, response) => {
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
const browser = spawn(process.env.CHROMIUM_PATH || 'chromium', [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });
let socket;
const exceptions = [];
try {
  let debugPort;
  for (let attempt = 0; attempt < 100; attempt++) {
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
  const wait = async (expression) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    console.error(await evaluate(`({notice:document.querySelector('#page-notice')?.textContent,status:document.querySelector('#create-status')?.textContent,invalid:Array.from(document.querySelectorAll('#create-form :invalid')).map(el=>el.id),busy:document.querySelector('#create-submit')?.disabled})`));
    throw new Error(`UI condition timed out: ${expression}`);
  };
  const key = async (key, code, windowsVirtualKeyCode) => {
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown', key, code, windowsVirtualKeyCode,
      ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}),
    });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  };
  const rowFor = `Array.from(document.querySelectorAll('.staff-row')).find(row=>row.textContent.includes('@browserworker'))`;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `${baseUrl}/signin.html` });
  await wait("!!document.querySelector('#username')");
  await evaluate(`document.querySelector('#username').value='tester';document.querySelector('#password').value=${JSON.stringify(TEST_PASSWORD)};document.querySelector('form').requestSubmit();`);
  await wait("!!document.querySelector('.queue-row')");
  assert.equal(await evaluate("!document.querySelector('#staff-management-link').hidden"), true);
  await evaluate("document.querySelector('#staff-management-link').click()");
  await wait("document.querySelectorAll('.staff-row').length === 2");
  await wait("document.querySelectorAll('.staff-history-entry').length === 50");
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
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.staff-row')).find(row=>row.textContent.includes('@tester')).querySelectorAll('button').length"), 0);
  await evaluate("document.querySelector('#username').value='browserworker';document.querySelector('#displayName').value='Synthetic Browser Worker';document.querySelector('#create-form').requestSubmit();");
  assert.equal(app.staff.countUsers(), 2, 'Unchecked identity verification must prevent creation');
  await evaluate("document.querySelector('#identityVerified').focus()");
  await key(' ', 'Space', 32);
  assert.equal(await evaluate("document.querySelector('#identityVerified').checked"), true);
  assert.equal(await evaluate("getComputedStyle(document.activeElement).outlineStyle !== 'none'"), true);
  await key('Tab', 'Tab', 9);
  assert.equal(await evaluate("document.activeElement.id"), 'create-submit');
  historyMode = 'error';
  await key('Enter', 'Enter', 13);
  await wait("!document.querySelector('#staff-code').hidden");
  await wait("!!document.querySelector('.staff-history-error')");
  assert.equal(await evaluate("!document.querySelector('#staff-code').hidden"), true, 'History failure must not dismiss newly issued codes');
  historyMode = 'normal';
  assert.equal(await evaluate("document.querySelector('#staff-code time').dateTime.length > 10"), true);
  assert.equal(await evaluate("document.activeElement.id"), 'staff-code-heading');
  // Inspect/select the code without returning it or losing the one-time display.
  await evaluate("document.querySelector('.staff-code-value').click()");
  assert.equal(await evaluate("!document.querySelector('#staff-code').hidden"), true);
  await evaluate("document.querySelector('#dismiss-staff-code').click()");
  assert.equal(await evaluate("document.querySelector('#staff-code').textContent"), '');
  await evaluate(`${rowFor}.querySelector('input[type=checkbox]').click();Array.from(${rowFor}.querySelectorAll('button')).find(b=>b.textContent.includes('Replace')).click();`);
  await wait("!document.querySelector('#staff-code').hidden");
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM staff_clerk_links').get().n, 1);
  await send('Page.reload');
  await wait("document.querySelectorAll('.staff-row').length === 3");
  assert.equal(await evaluate("document.querySelector('#staff-code').textContent"), '');
  await evaluate(`Array.from(${rowFor}.querySelectorAll('button')).find(b=>b.textContent==='Disable staff').click()`);
  assert.equal(await evaluate("document.activeElement.textContent"), 'Confirm disable');
  await key('Enter', 'Enter', 13);
  await wait(`${rowFor}?.textContent.includes('Disabled')`);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM staff_clerk_links').get().n, 0);
  await evaluate(`Array.from(${rowFor}.querySelectorAll('button')).find(b=>b.textContent==='Enable staff').click()`);
  await wait(`${rowFor}?.textContent.includes('Enabled') && !document.querySelector('#create-submit').disabled`);
  assert.equal(app.staff.listUsers().find((user) => user.username === 'browserworker').linkExpiresAt, null);
  await wait("document.querySelector('.staff-history-entry')?.textContent.includes('Staff access enabled')");
  assert.equal(await evaluate("document.querySelector('#staff-history').textContent.includes('browserworker')"), true);
  await mkdir('generated-artifacts', { recursive: true });
  for (const width of [390, 768, 820, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await delay(100);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `Page overflow at ${width}px`);
    assert.equal(await evaluate("Array.from(document.querySelectorAll('input,select')).filter(el=>!el.labels?.length && !el.getAttribute('aria-label')).length"), 0);
    await evaluate("document.querySelector('#history-heading').scrollIntoView()");
    assert.equal(await evaluate("Array.from(document.querySelectorAll('.staff-history-field')).every(el=>el.scrollWidth<=el.clientWidth)"), true, `History content overflow at ${width}px`);
    const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: false });
    await writeFile(`generated-artifacts/staff-management-${width}.jpg`, Buffer.from(image.data, 'base64'));
  }
  // Sign in with a different synthetic account, exercising the actual restricted UI.
  const beforeCaseworker = historyRequests;
  await evaluate(`fetch('/api/auth/signin',{method:'POST',body:JSON.stringify({username:'worker',password:${JSON.stringify(TEST_PASSWORD)}})}).then(()=>location.reload())`);
  await wait("document.querySelector('.staff-role-block')?.textContent.includes('caseworker')");
  assert.equal(await evaluate("document.querySelectorAll('#create-form,.staff-row').length"), 0);
  assert.equal(await evaluate("document.querySelectorAll('#staff-history,.staff-history-entry').length"), 0);
  assert.equal(historyRequests, beforeCaseworker, 'Caseworker page must not request history');
  assert.equal(exceptions.length, 0, 'No uncaught browser errors');
  console.log('Staff UI passed: staff operations, history refresh/pagination/error/retry/empty states, code preservation on history failure, caseworker restriction, keyboard focus, labels, and 390/768/1280px history layouts. Clerk sign-in itself was not tested.');
} finally {
  socket?.close();
  browser.kill('SIGTERM');
  await new Promise((resolve) => fixture.close(resolve));
  await app.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
