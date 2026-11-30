// Browser regression for agency-scoped live-contact approval review and editing.
// Uses an isolated synthetic server and test-only staff accounts.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer, TEST_PASSWORD } from '../tests/helpers/startTestServer.js';
import { chromiumPath } from './browser/chromiumPath.js';

const app = await startTestServer({ signedIn: false });
const profile = await mkdtemp(join(tmpdir(), 'live-contact-approval-'));
const browser = spawn(chromiumPath(), [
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
  if (!debugPort) throw new Error('Chromium did not start; install chromium or set CHROMIUM_PATH.');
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
    } else if (value.method === 'Runtime.exceptionThrown') exceptions.push(value.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)); }, 15_000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const value = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (value.exceptionDetails) throw new Error(value.result?.description || value.exceptionDetails.text);
    return value.result?.value;
  };
  const wait = async (expression) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error(`UI condition timed out: ${expression}`);
  };
  const click = async (text) => {
    assert.equal(await evaluate(`(() => {
      const button=[...document.querySelectorAll('button')].find(item=>item.textContent.trim()===${JSON.stringify(text)});
      if(!button||button.disabled)return false;button.click();return true;
    })()`), true, `Could not activate ${text}`);
  };
  const signIn = async (username) => {
    await send('Page.navigate', { url: `${app.baseUrl}/signin.html` });
    await wait("!!document.querySelector('#username')");
    await evaluate(`document.querySelector('#username').value=${JSON.stringify(username)};
      document.querySelector('#password').value=${JSON.stringify(TEST_PASSWORD)};
      document.querySelector('form').requestSubmit();`);
    await wait("!!document.querySelector('.queue-row')");
    await send('Page.navigate', { url: `${app.baseUrl}/support.html` });
    await wait("document.querySelector('.support-main h1')?.textContent === 'Contact center'");
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await signIn('tester');
  await click('Compliance');
  await wait("document.querySelector('.support-main h1')?.textContent === 'Compliance & safety'");
  assert.equal(await evaluate("document.querySelector('.support-card h2')?.textContent === 'This agency’s live-contact approval register'"), true);
  assert.equal(await evaluate("document.querySelector('.support-card table tbody tr').parentElement.children.length"), 21);
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('Consent: Disabled')"), true);

  await evaluate(`(() => {
    document.querySelector('#approval-channel').value='email';
    document.querySelector('#approval-purpose').value='general_support';
    document.querySelector('#approval-gate').value='consent';
    document.querySelector('#approval-status').value='approved';
    document.querySelector('#approval-status').dispatchEvent(new Event('change',{bubbles:true}));
    document.querySelector('#approval-policy-version').value='browser-test-v1';
    document.querySelector('#approval-evidence-reference').value='synthetic-agency-record';
    document.querySelector('#approval-status').closest('form').requestSubmit();
  })()`);
  await wait("document.querySelector('#support-notice')?.textContent.includes('Agency approval status saved')");
  assert.equal(app.db.prepare(`SELECT status FROM support_live_contact_approvals
    WHERE channel='email' AND purpose='general_support' AND approval_gate='consent'`).get().status, 'approved');
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('Not authorized')"), true);
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('do not turn on live messaging or calling')"), true);

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, 'Approval register must not overflow the mobile viewport.');

  await click('Sign out');
  await wait("location.pathname === '/signin.html'");
  await signIn('worker');
  await click('Compliance');
  await wait("document.querySelector('.support-main h1')?.textContent === 'Compliance & safety'");
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('Consent: Approved')"), true);
  assert.equal(await evaluate("!document.querySelector('#approval-status')"), true, 'Staff can review but cannot edit approvals.');
  assert.equal(exceptions.length, 0, exceptions.join('\n'));
  console.log('PASS: agency approval matrix defaults disabled, admins can save evidence-backed status, live use stays unauthorized, staff can review without editing, and the mobile view has no page overflow.');
} finally {
  if (socket) socket.close();
  const exited = new Promise((resolve) => browser.once('exit', resolve));
  browser.kill('SIGTERM');
  await Promise.race([exited, delay(2500)]);
  if (browser.exitCode === null) {
    browser.kill('SIGKILL');
    await exited;
  }
  await app.close();
  await rm(profile, { recursive: true, force: true });
}
