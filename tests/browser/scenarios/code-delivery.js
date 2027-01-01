// Optional real-browser regression check. Uses only an isolated in-memory synthetic app,
// normal staff sign-in, native Chromium DevTools, and Node built-ins. No extra dependencies.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer, TEST_PASSWORD } from '../../helpers/startTestServer.js';
import { chromiumPath } from '../../../scripts/browser/chromiumPath.js';
import { waitForCondition } from '../../../scripts/browser/waitForCondition.js';

const app = await startTestServer({ signedIn: false, clock: () => new Date() });
const profile = await mkdtemp(join(tmpdir(), 'delivery-chromium-'));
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
  if (!debugPort) throw new Error('Chromium did not start; ensure chromium is installed or set CHROMIUM_PATH.');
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
      exceptions.push(value.params.exceptionDetails.exception?.description || value.params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)); }, 15_000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const value = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);
    return value.result?.value;
  };
  const wait = (expression) => waitForCondition(evaluate, expression);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${app.baseUrl}/signin.html` });
  await wait("!!document.querySelector('#username')");
  await evaluate(`document.querySelector('#username').value='tester';document.querySelector('#password').value=${JSON.stringify(TEST_PASSWORD)};document.querySelector('form').requestSubmit();`);
  await wait("!!document.querySelector('.queue-row')");
  const caseId = app.caseIdFor('4826');
  await evaluate("Array.from(document.querySelectorAll('.queue-row')).find((row) => row.textContent.includes('4826, due'))?.click()");
  const destinationId = `cd-destination-${caseId}`;
  await wait(`!!document.getElementById(${JSON.stringify(destinationId)}) && !!document.querySelector('.cd-policy-form')`);
  assert.equal(await evaluate("document.querySelector('.cd-banner').textContent.includes('no messages leave this app')"), true);

  await evaluate(`document.getElementById(${JSON.stringify(destinationId)}).value='synthetic-browser@example.invalid';document.querySelector('.cd-card.cd-form').requestSubmit();`);
  await wait("!!document.querySelector('.cd-verify')");
  assert.equal(await evaluate("document.querySelector('.cd-record').textContent.includes('synthetic-browser')"), false);
  await evaluate("document.querySelectorAll('.cd-verify input[type=checkbox]').forEach(input=>{input.checked=true});document.querySelector('.cd-verify').requestSubmit();");
  await wait(`!!document.querySelector('#cd-send-confirm-${caseId}')`);

  // Policy editing is part of the actual staff UI, not a database shortcut.
  await evaluate(`document.querySelector('#cd-policy-cooldownSeconds-${caseId}').value='1';document.querySelector('.cd-policy-form').requestSubmit();`);
  await wait("document.querySelector('.cd-policy-facts')?.textContent.includes('Policy revision 2')");
  // Toggle the confirmation using a real keyboard action and verify visible focus.
  await evaluate("document.querySelector('.code-delivery').closest('details').open=true;");
  await evaluate(`document.querySelector('#cd-send-confirm-${caseId}').focus();`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  assert.equal(await evaluate(`document.querySelector('#cd-send-confirm-${caseId}').checked`), true);
  assert.equal(await evaluate("getComputedStyle(document.activeElement).outlineStyle !== 'none'"), true);
  await evaluate("document.querySelector('.cd-send form').requestSubmit();");
  await wait("document.querySelector('.cd-history')?.textContent.includes('Simulated delivered')");

  for (const [scenario, expected] of [['failure', 'Failed'], ['timeout', 'Unknown']]) {
    await delay(1100);
    await evaluate(`document.querySelector('#cd-send-scenario-${caseId}').value=${JSON.stringify(scenario)};document.querySelector('#cd-send-confirm-${caseId}').click();document.querySelector('.cd-send form').requestSubmit();`);
    await wait(`document.querySelector('.cd-history-row')?.textContent.includes(${JSON.stringify(expected)})`);
  }
  // A fourth send hits the per-case rolling limit; status history must remain unchanged.
  await delay(1100);
  await evaluate(`document.querySelector('#cd-send-confirm-${caseId}').click();document.querySelector('.cd-send form').requestSubmit();`);
  await wait("document.querySelector('.cd-send [role=alert]')?.textContent.includes('limit')");
  assert.equal(await evaluate("document.querySelectorAll('.cd-history-row').length"), 3);
  await mkdir('generated-artifacts', { recursive: true });
  for (const width of [390, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await delay(80);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `Page overflow at ${width}px`);
    const missingLabels = await evaluate(`Array.from(document.querySelectorAll('.code-delivery input,.code-delivery select')).filter(el=>!el.labels?.length && !el.getAttribute('aria-label')).length`);
    assert.equal(missingLabels, 0);
    await evaluate("document.querySelector('.code-delivery').scrollIntoView();");
    const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
    await writeFile(`generated-artifacts/code-delivery-${width}.jpg`, Buffer.from(image.data, 'base64'));
  }
  const checks = await evaluate(`Array.from(document.querySelectorAll('.cd-record input[type=checkbox]')).map(el=>el.id)`);
  assert.ok(checks.length > 0);
  await evaluate(`document.getElementById(${JSON.stringify(checks[0])}).click();Array.from(document.querySelectorAll('.cd-record button')).find(el=>el.textContent.includes('Withdraw')).click();`);
  // The page says "Contact withdrawn" before it refreshes, so wait for the refreshed status itself.
  await wait("document.querySelector('.cd-record .cd-chip')?.textContent === 'withdrawn'");
  assert.equal(await evaluate("document.querySelector('.cd-history').textContent.includes('Active')"), false);
  await evaluate(`document.querySelector('#cd-policy-enabled-${caseId}').click();document.querySelector('.cd-policy-form').requestSubmit();`);
  await wait("document.querySelector('.cd-send')?.textContent.includes('Sending is not available')");
  // Log out normally before changing users. The sign-in page redirects a signed-in user, so log out first.
  await evaluate("fetch('/api/auth/signout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})");
  await send('Page.navigate', { url: `${app.baseUrl}/signin.html` });
  await wait("!!document.querySelector('#username')");
  await evaluate(`document.querySelector('#username').value='worker';document.querySelector('#password').value=${JSON.stringify(TEST_PASSWORD)};document.querySelector('form').requestSubmit();`);
  await wait("!!document.querySelector('.code-delivery .cd-send')");
  assert.equal(await evaluate("!!document.querySelector('.cd-policy-form')"), false);
  assert.equal(exceptions.length, 0, exceptions.join('\n'));
  console.log('PASS: real staff sign-in; add/verify/consent; keyboard confirmation; delivered/failure/unknown; rate limit; policy editing; withdrawal/revocation; worker permissions; labels and overflow at 390/768/1280px; no browser exceptions.');
} finally {
  if (socket) socket.close();
  browser.kill('SIGTERM');
  await app.close();
  await delay(100);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
