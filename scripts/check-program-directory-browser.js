import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../tests/helpers/startTestServer.js';

const app = await startTestServer({ signedIn: false });
const profile = await mkdtemp(join(tmpdir(), 'program-directory-browser-'));
const browser = spawn(process.env.CHROMIUM_PATH || 'chromium', [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });

let socket;
try {
  let debugPort;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      debugPort = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
      break;
    } catch {
      await delay(50);
    }
  }
  if (!debugPort) throw new Error('Chromium did not start.');
  const page = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });

  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  socket.onmessage = (event) => {
    const value = JSON.parse(event.data);
    if (value.id) {
      const call = pending.get(value.id);
      if (!call) return;
      pending.delete(value.id);
      clearTimeout(call.timer);
      if (value.error) call.reject(new Error(value.error.message));
      else call.resolve(value.result);
    } else if (value.method === 'Runtime.exceptionThrown') {
      exceptions.push(value.params.exceptionDetails.text);
    }
  };

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Browser command timed out: ${method}`));
    }, 15000);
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
    throw new Error(`UI condition timed out: ${expression}`);
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `${app.baseUrl}/programs/` });
  await wait("document.querySelector('#result-count')?.textContent.includes('27 of 27')");

  assert.equal(await evaluate("document.querySelectorAll('.program-card').length"), 27);
  await evaluate("document.querySelector('#program-search').value='LOOP';document.querySelector('#program-search').dispatchEvent(new Event('input',{bubbles:true}))");
  await wait("document.querySelectorAll('.program-card').length===1");
  assert.match(await evaluate("document.querySelector('.program-card').textContent"), /Longtime Owner Occupants Program/);

  await evaluate("document.querySelector('#clear-filters').click()");
  await wait("document.querySelectorAll('.program-card').length===27");
  await evaluate("document.querySelector('#program-search').value='WRAP';document.querySelector('#program-search').dispatchEvent(new Event('input',{bubbles:true}))");
  await wait("document.querySelector('.program-card.source-review')");
  assert.equal(await evaluate("document.querySelector('.program-card.source-review .action-link')===null"), true);
  await evaluate("document.querySelector('#clear-filters').click()");

  await evaluate("document.querySelector('#routing-diagnostics').open=true;document.querySelector('#simulation-program').value='phl-homestead';document.querySelector('#simulation-form').requestSubmit()");
  await wait("!document.querySelector('#simulation-result').hidden");
  const simulated = await evaluate("document.querySelector('#simulation-result').textContent");
  assert.match(simulated, /synthetic test only/i);
  assert.match(simulated, /Not evaluated|not evaluated/i);
   assert.match(simulated, /Authority receiptNot part of this test/);

  await evaluate("document.querySelector('#program-search').focus()");
  assert.equal(await evaluate("document.activeElement.id==='program-search'"), true);
  for (const width of [390, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    await wait('document.documentElement.clientWidth > 0');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `No horizontal overflow at ${width}px`);
  }
  for (const path of ['/apply.html', '/partner.html']) {
    await send('Page.navigate', { url: `${app.baseUrl}${path}` });
    const notice = 'Development environment';
    await wait(`document.body.textContent.includes(${JSON.stringify(notice)})`);
    if (path === '/apply.html') {
      await wait("document.querySelector('#application-number')");
       assert.match(await evaluate("document.querySelector('#development-notice').textContent"), /official filing use agency-approved connections/i);
      assert.doesNotMatch(await evaluate("document.querySelector('#help-line').textContent"), /\[PHONE NUMBER\]/);
      await evaluate("document.querySelector('#application-number').focus()");
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      assert.equal(await evaluate("document.activeElement.id"), 'applicant-code');
    } else {
      await wait("document.querySelector('#partner-id')");
      assert.match(await evaluate('document.body.textContent'), /official state reporting follows the agency.s configured state-system workflow/i);
    }
    for (const width of [390, 768, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `${path}: no horizontal overflow at ${width}px`);
    }
  }
  assert.deepEqual(exceptions, []);
  console.log('Public workflow browser checks passed: directory alias, filters, synthetic routing/disclosures, applicant keyboard navigation, and 390/768/1280px layouts.');
} finally {
  socket?.close();
  const browserExited = once(browser, 'exit').catch(() => {});
  browser.kill('SIGTERM');
  await Promise.race([browserExited, delay(2500)]);
  if (browser.exitCode === null) {
    browser.kill('SIGKILL');
    await browserExited;
  }
  await app.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
