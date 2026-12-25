// Phone-sized browser regression for the applicant consent and document flow.
// Uses an isolated synthetic app, one-time applicant access, Chromium DevTools,
// and Node built-ins only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../../helpers/startTestServer.js';
import { chromiumPath } from '../../../scripts/browser/chromiumPath.js';
import { waitForCondition } from '../../../scripts/browser/waitForCondition.js';

const app = await startTestServer({ signedIn: false });
const staff = await app.signIn('tester');
const caseId = app.caseIdFor('4826');
const accessCode = await app.call(`/api/cases/${caseId}/applicant-access`, {
  method: 'POST', body: {}, as: staff.cookie,
});
const profile = await mkdtemp(join(tmpdir(), 'applicant-consent-mobile-'));
const emptyPng = join(profile, 'empty-test.png');
const validPng = join(profile, 'synthetic-pay-stub.png');
await writeFile(emptyPng, Buffer.alloc(0));
await writeFile(validPng, Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
const browser = spawn(chromiumPath(), [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });
let socket;
const exceptions = [];
const fileChooserEvents = [];

try {
  let debugPort;
  for (let attempt = 0; attempt < 300; attempt += 1) {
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
    } else if (value.method === 'Page.fileChooserOpened') {
      fileChooserEvents.push(value.params);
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
  const wait = (expression) => waitForCondition(evaluate, expression);
  const selectThroughFilePicker = async (filePath) => {
    const target = await evaluate(`(() => {
      const trigger = document.querySelector('label[for="pay-stub-files"]')
        || Array.from(document.querySelectorAll('#app button')).find((button) => /choose.*pay/i.test(button.textContent));
      const rect = trigger.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ ...target, id: 1, radiusX: 1, radiusY: 1, force: 1 }],
    });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    let chooser;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      chooser = fileChooserEvents.shift();
      if (chooser) break;
      await delay(50);
    }
    assert.ok(chooser, 'tapping Add a pay stub opens the browser file picker');
    await send('DOM.setFileInputFiles', { files: [filePath], backendNodeId: chooser.backendNodeId });
  };
  const assertUploadErrorFitsPhone = async (width) => {
    await setWidth(width);
    const metrics = await evaluate(`(() => {
      const alert = document.querySelector('#app [role="alert"]');
      const rect = alert?.getBoundingClientRect();
      return {
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        left: rect?.left,
        right: rect?.right,
        fontSize: alert ? Number.parseFloat(getComputedStyle(alert).fontSize) : 0,
        text: alert?.textContent,
      };
    })()`);
    assert.equal(metrics.viewport, width, `upload error check uses ${width}px viewport`);
    assert.ok(metrics.text, 'upload failure is announced in an alert');
    assert.ok(metrics.left >= 0 && metrics.right <= width, `upload error fits ${width}px viewport`);
    assert.ok(metrics.document <= width, `upload error does not cause horizontal scrolling at ${width}px`);
    assert.ok(metrics.fontSize >= 14, `upload error text is readable at ${width}px`);
    assert.match(metrics.text, /That file is empty/i);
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
  const assertConsentAtZoom = async (width, context) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width, height: 844, deviceScaleFactor: 2, mobile: true,
    });
    const layout = await evaluate(`(() => {
      const root = document.documentElement;
      const panel = document.querySelector('.consent-panel');
      const notice = panel?.querySelector('.section-note');
      const label = panel?.querySelector('label');
      const feedback = document.querySelector('#app [role="alert"]');
      return {
        viewport: root.clientWidth,
        devicePixelRatio: window.devicePixelRatio,
        document: root.scrollWidth,
        overflowing: Array.from(document.querySelectorAll('*'))
          .filter((el) => el.getBoundingClientRect().right > root.clientWidth + 0.5)
          .slice(0, 6)
          .map((el) => ({ tag: el.tagName, cls: el.className, right: Math.round(el.getBoundingClientRect().right), text: (el.textContent || '').trim().slice(0, 40) })),
        panel: panel && {
          left: panel.getBoundingClientRect().left,
          right: panel.getBoundingClientRect().right,
        },
        notice: notice && {
          text: notice.textContent,
          fontSize: Number.parseFloat(getComputedStyle(notice).fontSize),
          scrollWidth: notice.scrollWidth,
          clientWidth: notice.clientWidth,
        },
        label: label && {
          right: label.getBoundingClientRect().right,
          scrollWidth: label.scrollWidth,
          clientWidth: label.clientWidth,
        },
        feedback: feedback && {
          text: feedback.textContent,
          scrollWidth: feedback.scrollWidth,
          clientWidth: feedback.clientWidth,
          right: feedback.getBoundingClientRect().right,
        },
      };
    })()`);
    assert.equal(layout.viewport, width, `${context}: 200% zoom uses half-width CSS layout`);
    assert.equal(layout.devicePixelRatio, 2, `${context}: 200% zoom doubles the rendered pixel scale`);
    assert.ok(layout.document <= width, `${context}: no horizontal page scrolling at 200% text zoom (scrollWidth=${layout.document}, viewport=${width}, overflowing=${JSON.stringify(layout.overflowing)})`);
    assert.ok(layout.panel && layout.panel.left >= 0 && layout.panel.right <= width, `${context}: consent panel fits the zoomed viewport`);
    assert.ok(layout.notice?.text, `${context}: complete consent notice remains present`);
    assert.ok(layout.notice.fontSize >= 14, `${context}: consent notice remains readable before browser zoom`);
    assert.ok(layout.notice.scrollWidth <= layout.notice.clientWidth, `${context}: consent notice wraps without horizontal clipping`);
    assert.ok(layout.label && layout.label.right <= width, `${context}: consent control label fits the zoomed viewport`);
    assert.ok(layout.label.scrollWidth <= layout.label.clientWidth, `${context}: consent control label is not clipped`);
    if (layout.feedback) {
      assert.ok(layout.feedback.text, `${context}: withdrawal feedback remains present`);
      assert.ok(layout.feedback.right <= width, `${context}: withdrawal feedback fits the zoomed viewport`);
      assert.ok(layout.feedback.scrollWidth <= layout.feedback.clientWidth, `${context}: withdrawal feedback is not clipped`);
    }

    const controls = await evaluate(`Array.from(document.querySelectorAll('#income-consent, .button-row button')).map((element) => {
      element.scrollIntoView({ block: 'center' });
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        text: element.textContent || element.id,
        visible: rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= innerWidth,
        operable: !element.disabled && (hit === element || element.contains(hit)),
      };
    })`);
    assert.ok(controls.length >= 2, `${context}: consent checkbox and action controls are present`);
    for (const control of controls) {
      assert.ok(control.visible, `${context}: ${control.text} is visible without horizontal scrolling`);
      assert.ok(control.operable, `${context}: ${control.text} can be operated`);
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await setWidth(390);
  await send('Page.setInterceptFileChooserDialog', { enabled: true });
  await send('DOM.enable');
  await send('Page.navigate', { url: `${app.baseUrl}/apply.html` });
  await wait("!!document.querySelector('#application-number')");
  await evaluate(`document.querySelector('#application-number').value='4826';
    document.querySelector('#applicant-code').value=${JSON.stringify(accessCode.json.code)};
    document.querySelector('#app form').requestSubmit();`);
  await wait("!!document.querySelector('input[name=how][value=docs]')");

  await evaluate("document.querySelector('input[name=how][value=docs]').click()");
  const consentNotice = await evaluate("document.querySelector('.consent-panel .section-note').textContent");
  assert.match(consentNotice, /fabricated test information only/i);
  assert.match(consentNotice, /staff (?:to review|will review)/i);
  assert.equal(await evaluate("document.querySelector('#app').textContent.includes('staff must check the results')"), true);
  await assertFitsPhone(390, 'source selection');
  await assertFitsPhone(360, 'source selection');
  await assertConsentAtZoom(195, 'source selection');
  await setWidth(390);

  await evaluate("document.querySelector('#income-consent').click();document.querySelector('#app form').requestSubmit()");
  await wait("!!document.querySelector('#pay-stub-files')");
  assert.equal(await evaluate("document.querySelector('#app').textContent.includes('caseworker must check the document')"), true);
  await assertFitsPhone(390, 'document step');
  await assertFitsPhone(360, 'document step');

  await setWidth(390);
  await selectThroughFilePicker(emptyPng);
  await wait("!!document.querySelector('#app [role=\"alert\"]')");
  await assertUploadErrorFitsPhone(390);
  await assertUploadErrorFitsPhone(360);

  await selectThroughFilePicker(validPng);
  await wait("document.querySelector('.file-list li .ok')?.textContent === 'Added'");
  assert.equal(await evaluate("document.querySelector('.file-list li span').textContent"), 'synthetic-pay-stub.png');
  assert.equal(await evaluate("document.querySelector('#app [role=\"alert\"]') === null"), true, 'successful retry clears the previous upload error');
  await assertFitsPhone(390, 'uploaded document list');
  await assertFitsPhone(360, 'uploaded document list');
  await setWidth(390);
  await evaluate("Array.from(document.querySelectorAll('#app button')).find(button=>button.textContent==='Review my pay stubs').click()");
  await wait("document.querySelector('#app h1')?.textContent === 'Review the information before sending'");
  assert.equal(await evaluate("document.querySelector('#app').textContent.includes('1 example document for staff review')"), true);
  await evaluate("Array.from(document.querySelectorAll('#app button')).find(button=>button.textContent==='Back').click()");
  await wait("document.querySelector('#app h1')?.textContent === 'Add your pay stubs'");

  await evaluate("Array.from(document.querySelectorAll('#app button')).find(button=>button.textContent==='Back').click()");
  await wait("Array.from(document.querySelectorAll('#app button')).some(button=>button.textContent==='Withdraw consent')");
  await evaluate("Array.from(document.querySelectorAll('#app button')).find(button=>button.textContent==='Withdraw consent').click()");
  await wait("document.querySelector('#app').textContent.includes('Consent withdrawn.')");
  assert.equal(await evaluate("document.querySelector('#income-consent').checked"), false);
  await assertFitsPhone(360, 'withdrawn consent');
  await assertConsentAtZoom(195, 'withdrawn consent');

  await evaluate("document.querySelector('#income-consent').click();document.querySelector('#app form').requestSubmit()");
  await wait("!!document.querySelector('#pay-stub-files')");
  assert.equal(await evaluate("document.querySelector('#app h1').textContent"), 'Add your pay stubs');
  assert.equal(await evaluate("document.querySelector('.file-list li span')?.textContent"), 'synthetic-pay-stub.png', 'uploaded file remains available after consent is restored');
  assert.equal(exceptions.length, 0, 'No uncaught browser exceptions');
  console.log('PASS: mobile upload and consent flows, including 200% zoom layout, visible controls, withdrawal feedback, and no horizontal scrolling.');
} finally {
  socket?.close();
  const exited = new Promise((resolve) => browser.once('exit', resolve));
  browser.kill('SIGTERM');
  await Promise.race([exited, delay(2500)]);
  if (browser.exitCode === null) {
    browser.kill('SIGKILL');
    await exited;
  }
  // Chromium's helper processes can still be writing here just after it exits, so removal is retried.
  await Promise.all([rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }), app.close()]);
}
