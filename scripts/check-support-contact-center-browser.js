// Browser regression for the synthetic contact-center UI; uses isolated test data only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer, TEST_PASSWORD } from '../tests/helpers/startTestServer.js';

const app = await startTestServer({ signedIn: false, clock: () => new Date() });
const profile = await mkdtemp(join(tmpdir(), 'support-contact-center-'));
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
    } else if (value.method === 'Runtime.exceptionThrown') {
      exceptions.push(value.params.exceptionDetails.text);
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
  const wait = async (expression) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error(`UI condition timed out: ${expression}`);
  };
  const clickText = async (text) => {
    const clicked = await evaluate(`(() => { const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === ${JSON.stringify(text)}); if (!button || button.disabled) return false; button.click(); return true; })()`);
    assert.equal(clicked, true, `Could not activate ${text}`);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${app.baseUrl}/signin.html` });
  await wait("!!document.querySelector('#username')");
  await evaluate(`document.querySelector('#username').value='tester';document.querySelector('#password').value=${JSON.stringify(TEST_PASSWORD)};document.querySelector('form').requestSubmit();`);
  await wait("!!document.querySelector('.queue-row')");
  await send('Page.navigate', { url: `${app.baseUrl}/support.html` });
  await wait("!!document.querySelector('.support-main h1')");

  await clickText('Call center');
  await wait("document.querySelector('.support-main h1')?.textContent === 'Call center'");
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('No real calls are placed')"), true);
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('No phone interactions')"), true);

  await clickText('Overview & queue');
  await clickText('New interaction');
  await wait("!!document.querySelector('#new-channel')");
  await evaluate(`document.querySelector('#new-channel').value='phone';document.querySelector('#new-category').value='general';document.querySelector('#new-fixture').value='phone_fixture';document.querySelector('#new-channel').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('form.support-card').requestSubmit();`);
  await wait("!!document.querySelector('#practice-call-heading')");
  assert.equal(await evaluate("document.querySelector('.support-call-note').textContent.includes('do not dial')"), true);
  assert.equal(await evaluate("!document.querySelector('input[type=tel]') && ![...document.querySelectorAll('button')].some(button => /record call/i.test(button.textContent))"), true);

  // Starting by keyboard confirms the action remains operable without a mouse.
  await evaluate("document.querySelector('button').focus()");
  const startFocused = await evaluate("(() => { const b=[...document.querySelectorAll('button')].find(item=>item.textContent.trim()==='Start practice call'); if(!b)return false; b.focus(); return document.activeElement===b; })()");
  assert.equal(startFocused, true);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await wait("Array.from(document.querySelectorAll('.support-card')).find(card=>card.querySelector('#practice-call-heading'))?.textContent.includes('Practice call active')");

  await clickText('Put on hold');
  await wait("Array.from(document.querySelectorAll('.support-card')).find(card=>card.querySelector('#practice-call-heading'))?.textContent.includes('Practice call on hold')");
  await clickText('Resume call');
  await wait("Array.from(document.querySelectorAll('.support-card')).find(card=>card.querySelector('#practice-call-heading'))?.textContent.includes('Practice call active')");
  await evaluate(`(() => { const select=document.querySelector('#practice-call-transfer-to'); const option=[...select.options].find(item=>item.textContent==='Plain Caseworker'); if(!option)return false; select.value=option.value; return true; })()`);
  await clickText('Warm transfer');
  await wait("document.querySelector('.support-main').textContent.includes('Plain Caseworker')");
  await clickText('End practice call');
  await wait("Array.from(document.querySelectorAll('.support-card')).find(card=>card.querySelector('#practice-call-heading'))?.textContent.includes('Practice call ended')");

  await evaluate(`(() => { const input=document.querySelector('#callback-scheduled-at'); const date=new Date(Date.now()+24*60*60*1000); date.setMinutes(0,0,0); input.value=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16); input.closest('form').requestSubmit(); })()`);
  await wait("document.querySelector('#support-notice')?.textContent.includes('Callback reminder updated')");
  await wait("document.querySelector('.support-main').textContent.includes('Scheduled')");
  await clickText('Appointments');
  await wait("document.querySelector('.support-main h1')?.textContent === 'Appointments'");
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('Notifications sent')"), true);
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('Fictional phone fixture')"), true);
  await clickText('Open record');
  await wait("!!document.querySelector('#callback-heading')");
  await clickText('Cancel reminder');
  await wait("document.querySelector('#support-notice')?.textContent.includes('Callback reminder updated')");

  await clickText('Scripts & FAQ');
  await wait("document.querySelector('.support-main h1')?.textContent === 'Scripts & FAQ'");
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('not agency-approved scripts')"), true);
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('No agency-approved benefit articles are configured')"), true);
  await clickText('Compliance');
  await wait("document.querySelector('.support-main h1')?.textContent === 'Compliance & safety'");
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('Not connected')"), true);
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('Call recording enabled: No')"), true);
  await clickText('Performance');
  await wait("document.querySelector('.support-main h1')?.textContent === 'Performance'");

  await clickText('Call center');
  await wait("document.querySelector('.support-main h1')?.textContent === 'Call center'");
  await evaluate(`(() => { const search=document.querySelector('#call-center-search'); search.value='Fictional phone fixture'; search.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await wait("document.querySelector('.support-main').textContent.includes('Fictional phone fixture')");
  assert.equal(await evaluate("document.querySelector('.support-main').textContent.includes('No matching phone interactions')"), false);
  await evaluate(`(() => { const search=document.querySelector('#call-center-search'); search.value=''; search.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await wait("!!document.querySelector('#call-center-search')");
  await mkdir('generated-artifacts', { recursive: true });
  for (const width of [390, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await delay(100);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `Horizontal overflow at ${width}px`);
    for (const [label, heading] of [
      ['Appointments', 'Appointments'],
      ['Scripts & FAQ', 'Scripts & FAQ'],
      ['Compliance', 'Compliance & safety'],
      ['Performance', 'Performance'],
    ]) {
      await clickText(label);
      await wait(`document.querySelector('.support-main h1')?.textContent === ${JSON.stringify(heading)}`);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `Horizontal overflow on ${label} at ${width}px`);
    }
    await clickText('Call center');
    await wait("document.querySelector('.support-main h1')?.textContent === 'Call center'");
    const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
    await writeFile(`generated-artifacts/support-contact-center-${width}.jpg`, Buffer.from(image.data, 'base64'));
  }
  assert.equal(exceptions.length, 0, exceptions.join('\n'));
  console.log('PASS: authenticated support UI; synthetic queue and call controls; callback schedule/cancel; scripts/FAQ, compliance, performance; keyboard start; no dialing or recording; all views responsive at 390/768/1280px; no browser exceptions.');
} finally {
  if (socket) socket.close();
  browser.kill('SIGTERM');
  await app.close();
  await delay(100);
  await rm(profile, { recursive: true, force: true });
}
