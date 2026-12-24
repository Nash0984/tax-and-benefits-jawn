import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer, TEST_PASSWORD } from '../../helpers/startTestServer.js';
import { chromiumPath } from '../../../scripts/browser/chromiumPath.js';

const app = await startTestServer({
  signedIn: false,
  aiProviderAdapters: [{
    id: 'synthetic-text',
    displayName: 'Synthetic Test Adapter',
    capabilities: ['text', 'structured-output'],
    tasks: ['explanation', 'translation'],
    validateModelId: (modelId) => modelId === 'synthetic-model-v1',
    generate: async () => { throw new Error('The browser test must not call a model.'); },
  }],
});
app.staff.assignOwner('tester', 'synthetic browser fixture');
const signedIn = await app.signIn('tester', TEST_PASSWORD);
const token = signedIn.cookie.split('=')[1];
const profile = await mkdtemp(join(tmpdir(), 'ai-provider-settings-browser-'));
const browser = spawn(chromiumPath(), [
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
  const pressTab = async () => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  };
  const pressEnter = async () => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCookie', {
    url: app.baseUrl,
    name: 'ivs_session',
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
  });
  await send('Page.navigate', { url: `${app.baseUrl}/caseworker.html` });
  await wait("document.querySelector('#ai-provider-settings-link')?.hidden===false");
  assert.equal(await evaluate("document.querySelector('#ai-provider-settings-link').getAttribute('href')"), '/ai-provider-settings.html');
  await evaluate("document.querySelector('#ai-provider-settings-link').click()");
  await wait("document.querySelector('#settings-page')?.hidden===false");
  await pressTab();
  assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true, 'Provider settings expose a skip link');
  await pressEnter();
  assert.equal(await evaluate("document.activeElement.id"), 'settings-page', 'The provider-settings skip link focuses the main form');
  assert.match(await evaluate("document.querySelector('#settings-actor').textContent"), /Agency owner/);
  assert.equal(await evaluate("document.querySelector('#profile-fieldset').disabled"), false);
  assert.match(await evaluate("document.querySelector('#provider-catalog').textContent"), /server-side provider(?: adapter)? available/);
  await evaluate("document.querySelector('#client-reference').focus()");
  await pressTab();
  assert.equal(await evaluate("document.activeElement.matches('a[href],button,input,select,textarea')"), true);
  assert.equal(await evaluate("getComputedStyle(document.activeElement).outlineStyle"), 'solid');

  await evaluate("document.querySelector('#client-reference').value='browser-contract';document.querySelector('#client-reference').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#client-override-reference').value='browser-contract';document.querySelector('#add-client-override').click();document.querySelector('#profile-id').value='primary-text';document.querySelector('#provider-id').value='synthetic-text';document.querySelector('#model-id').value='synthetic-model-v1';document.querySelector('#profile-enabled').checked=true;document.querySelector('#add-profile').click()");
  assert.equal(await evaluate("document.querySelector('#provider-profiles').textContent.includes('primary-text')"), true);
  await evaluate("document.querySelector('#client-route-0-explanation').value='primary-text';document.querySelector('#client-route-0-explanation').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#routing-enabled').checked=true;document.querySelector('#provider-settings-form').requestSubmit()");
  await wait("document.querySelector('#settings-notice').textContent.includes('Agency settings saved')");
  assert.equal(app.db.prepare('SELECT revision FROM ai_provider_policy WHERE id=1').get().revision, 1);
  const savedPolicy = JSON.parse(app.db.prepare('SELECT policy_json FROM ai_provider_policy WHERE id=1').get().policy_json);
  assert.equal(savedPolicy.clientReference, 'browser-contract');
  assert.deepEqual(savedPolicy.clientOverrides, [{ clientReference: 'browser-contract', taskRoutes: { explanation: 'primary-text' } }]);

  for (const width of [390, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    await wait('document.documentElement.clientWidth > 0');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `No horizontal overflow at ${width}px`);
  }

  app.db.prepare("UPDATE ai_provider_policy SET policy_json = '{broken-json' WHERE id=1").run();
  await send('Page.navigate', { url: `${app.baseUrl}/ai-provider-settings.html` });
  await wait("document.querySelector('#settings-notice').textContent.includes('Provider configuration needs attention')");
  assert.match(await evaluate("document.querySelector('#settings-actor').textContent"), /Agency owner/);
  await evaluate("document.querySelector('#provider-settings-form').requestSubmit()");
  await wait("document.querySelector('#settings-notice').textContent.includes('Agency settings saved')");
  assert.equal((await app.call('/api/session', { as: signedIn.cookie })).json.user.isOwner, true);
  assert.deepEqual(exceptions, []);
  console.log('AI provider settings browser checks passed: owner access, client route save, safe recovery, keyboard focus, and 390/768/1280px layouts.');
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
