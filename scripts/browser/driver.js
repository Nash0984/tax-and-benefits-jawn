import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromiumPath } from './chromiumPath.js';

export async function browserDriver() {
  const profile = await mkdtemp(join(tmpdir(), 'role-workflows-browser-'));
  const browser = spawn(chromiumPath(), [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  // Keep the tail of the browser's error output and any launch failure, so a failed start says why.
  let startupOutput = '';
  let launchFailure = '';
  browser.stderr.on('data', (chunk) => { startupOutput = (startupOutput + chunk).slice(-2000); });
  browser.once('error', (error) => { launchFailure = error.message; });
  browser.once('exit', (code, signal) => { launchFailure ||= `exited with ${code ?? signal}`; });
  let port;
  // A cold first start of a browser can be slow on a shared runner, so allow 15 seconds.
  for (let i = 0; i < 300 && !launchFailure; i++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await delay(50); }
  }
  if (!port) {
    browser.kill();
    throw new Error(`Chromium did not start${launchFailure ? ` (${launchFailure})` : ''}. ${startupOutput}`.trim());
  }
  const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  const networkErrors = [];
  const navigationWaiters = [];
  socket.onmessage = ({ data }) => {
    const value = JSON.parse(data);
    if (value.id) {
      const entry = pending.get(value.id);
      if (!entry) return;
      pending.delete(value.id); clearTimeout(entry.timer);
      if (value.error) entry.reject(new Error(value.error.message)); else entry.resolve(value.result);
    } else if (value.method === 'Runtime.exceptionThrown') {
      exceptions.push(value.params.exceptionDetails.exception?.description || value.params.exceptionDetails.text);
    } else if (value.method === 'Network.responseReceived' && value.params.response.status >= 400) {
      networkErrors.push(`${value.params.response.status} ${new URL(value.params.response.url).pathname}`);
    } else if (value.method === 'Page.loadEventFired') {
      for (const waiter of navigationWaiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.resolve();
      }
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)); }, 20000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  };
  const navigate = async (url) => {
    let waiter;
    const loaded = new Promise((resolve, reject) => {
      waiter = { resolve, reject, timer: setTimeout(() => {
        navigationWaiters.splice(navigationWaiters.indexOf(waiter), 1);
        reject(new Error(`Page navigation timed out: ${url}`));
      }, 20000) };
      navigationWaiters.push(waiter);
    });
    try {
      const result = await send('Page.navigate', { url });
      if (result.errorText) throw new Error(result.errorText);
      await loaded;
    } catch (error) {
      const index = navigationWaiters.indexOf(waiter);
      if (index >= 0) navigationWaiters.splice(index, 1);
      clearTimeout(waiter.timer);
      throw error;
    }
  };
  const wait = async (expression) => {
    for (let i = 0; i < 150; i++) {
      try { if (await evaluate(`Boolean(document.body && (${expression}))`)) return; }
      catch (error) { if (!/context|navigat/i.test(error.message)) throw error; }
      await delay(50);
    }
    throw new Error(`UI state timed out: ${expression}`);
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  return { send, evaluate, wait, exceptions, networkErrors, navigate,
    async responsive(label) {
      for (const width of [390, 768, 1280]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
        assert.equal(await evaluate(`document.documentElement.scrollWidth <= ${width + 1} && innerWidth <= ${width + 1}`), true, `${label} overflow or auto-scaling at ${width}`);
      }
      assert.equal(await evaluate("[...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(el=>!el.labels?.length&&!el.getAttribute('aria-label')).length"), 0, `${label} missing labels`);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      assert.notEqual(await evaluate('getComputedStyle(document.activeElement).outlineStyle'), 'none', `${label} visible keyboard focus`);
    },
    async screenshot(name) {
      await mkdir('generated-artifacts', { recursive: true });
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      await writeFile(`generated-artifacts/${name}.jpg`, Buffer.from(shot.data, 'base64'));
    },
    async close() { socket.close(); browser.kill('SIGTERM'); await delay(150); await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}
