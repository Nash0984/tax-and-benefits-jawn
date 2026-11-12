// Phone-sized browser regression for the applicant consent and document flow.
// Uses an isolated synthetic app, one-time applicant access, Chromium DevTools,
// and Node built-ins only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../tests/helpers/startTestServer.js';

const app = await startTestServer({ signedIn: false });
const staff = await app.signIn('tester');
const caseId = app.caseIdFor('4826');
const accessCode = await app.call(`/api/cases/${caseId}/applicant-access`, {
  method: 'POST', body: {}, as: staff.cookie,
});
const profile = await mkdtemp(join(tmpdir(), 'applicant-consent-mobile-'));
const browser = spawn(process.env.CHROMIUM_PATH || 'chromium', [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });
let socket;
const exceptions = [];

try {
  let debugPort;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      debugPort = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
      break;
    } catch {
      await delay(50);
    }
  }
  if (!debugPort) throw new Error('Chromium did not start; install chromium or set CHROMIUM_PATH.');

  const page = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });

  let sequence = 0;
  const pending = new Map();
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
      exceptions.push(value.params.exceptionDetails.exception?.description || value.params.exceptionDetails.text);
    }
  };

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Browser command timed out: ${method}`));
    }, 15_000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const value = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true, userGesture: true,
    });
    if (value.exceptionDetails) {
      throw new Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);
    }
    return value.result?.value;
  };
  const wait = async (expression) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error(`UI condition timed out: ${expression}`);
  };
  const setWidth = async (width) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width, height: 844, deviceScaleFactor: 1, mobile: true,
    });
  };
  const assertFitsPhone = async (width, context) => {
    await setWidth(width);
    const metrics = await evaluate(`(() => {
      const root = document.documentElement;
      const panel = document.querySelector('.consent-panel') || document.querySelector('#app');
      const notice = panel?.querySelector('.section-note') || panel?.querySelector('p');
      const consentLabel = panel?.querySelector('label') || panel?.querySelector('h1');
      const rect = (element) => {
        const value = element.getBoundingClientRect();
        return { left: value.left, right: value.right, width: value.width };
      };
      return {
        viewport: root.clientWidth,
        document: root.scrollWidth,
        panel: rect(panel),
        notice: rect(notice),
        noticeFontSize: Number.parseFloat(getComputedStyle(notice).fontSize),
        consentLabel: rect(consentLabel),
      };
    })()`);
    assert.equal(metrics.viewport, width, `${context}: requested phone width is active`);
    assert.ok(metrics.document <= metrics.viewport, `${context}: no horizontal page scrolling at ${width}px`);
    assert.ok(metrics.panel.right <= width, `${context}: consent panel fits at ${width}px`);
    assert.ok(metrics.notice.right <= width, `${context}: consent notice fits at ${width}px`);
    assert.ok(metrics.consentLabel.right <= width, `${context}: consent choice fits at ${width}px`);
    assert.ok(metrics.noticeFontSize >= 14, `${context}: consent notice remains readable at ${width}px`);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await setWidth(390);
  await send('Page.navigate', { url: `${app.baseUrl}/apply.html` });
  await wait("!!document.querySelector('#application-number')");
  await evaluate(`document.querySelector('#application-number').value='4826';
    document.querySelector('#applicant-code').value=${JSON.stringify(accessCode.json.code)};
    document.querySelector('#app form').requestSubmit();`);
  await wait("!!document.querySelector('input[name=how][value=docs]')");

  await evaluate("document.querySelector('input[name=how][value=docs]').click()");
  const consentNotice = await evaluate("document.querySelector('.consent-panel .section-note').textContent");
  assert.match(consentNotice, /synthetic test information only/i);
  assert.match(consentNotice, /staff (?:to review|will review)/i);
  assert.equal(await evaluate("document.querySelector('#app').textContent.includes('staff must review the evidence')"), true);
  await assertFitsPhone(390, 'source selection');
  await assertFitsPhone(360, 'source selection');
  await setWidth(390);

  await evaluate("document.querySelector('#income-consent').click();document.querySelector('#app form').requestSubmit()");
  await wait("!!document.querySelector('#pay-stub-files')");
  assert.equal(await evaluate("document.querySelector('#app').textContent.includes('caseworker must review the evidence')"), true);
  await assertFitsPhone(390, 'document step');
  await assertFitsPhone(360, 'document step');

  await evaluate("Array.from(document.querySelectorAll('#app button')).find(button=>button.textContent==='Back').click()");
  await wait("Array.from(document.querySelectorAll('#app button')).some(button=>button.textContent==='Withdraw consent')");
  await evaluate("Array.from(document.querySelectorAll('#app button')).find(button=>button.textContent==='Withdraw consent').click()");
  await wait("document.querySelector('#app').textContent.includes('Consent withdrawn.')");
  assert.equal(await evaluate("document.querySelector('#income-consent').checked"), false);
  await assertFitsPhone(360, 'withdrawn consent');

  await evaluate("document.querySelector('#income-consent').click();document.querySelector('#app form').requestSubmit()");
  await wait("!!document.querySelector('#pay-stub-files')");
  assert.equal(await evaluate("document.querySelector('#app h1').textContent"), 'Add your pay stubs');
  assert.equal(exceptions.length, 0, 'No uncaught browser exceptions');
  console.log('PASS: applicant source consent, acceptance, withdrawal, staff-review notice, and document step fit 360px and 390px phone widths.');
} finally {
  socket?.close();
  const exited = new Promise((resolve) => browser.once('exit', resolve));
  browser.kill('SIGTERM');
  await Promise.race([exited, delay(2500)]);
  if (browser.exitCode === null) {
    browser.kill('SIGKILL');
    await exited;
  }
  await Promise.all([rm(profile, { recursive: true, force: true }), app.close()]);
}
