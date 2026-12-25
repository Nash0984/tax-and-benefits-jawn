import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../../helpers/startTestServer.js';
import { chromiumPath } from '../../../scripts/browser/chromiumPath.js';

const sourcePack = JSON.parse(await readFile(new URL('../../../config/jurisdiction-snap-sources.json', import.meta.url), 'utf8'));
const app = await startTestServer({ signedIn: false, multiAgency: true, neutralEntry: true, jurisdictionIncomeSources: sourcePack });
const profile = await mkdtemp(join(tmpdir(), 'program-directory-browser-'));
const browser = spawn(chromiumPath(), [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });

let socket;
try {
  let debugPort;
  for (let attempt = 0; attempt < 300; attempt++) {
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
    let lastError;
    for (let attempt = 0; attempt < 100; attempt++) {
      // The page can be mid-navigation, with no document body yet, so an
      // evaluation error is retried until the condition holds or time runs out.
      try {
        if (await evaluate(expression)) return;
      } catch (error) {
        lastError = error;
      }
      await delay(50);
    }
    throw new Error(`UI condition timed out: ${expression}${lastError ? ` (last error: ${lastError.message})` : ''}`);
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `${app.baseUrl}/programs/` });
  await wait("document.querySelector('#result-count')?.textContent.includes('27 of 27')");

  assert.equal(await evaluate("document.querySelectorAll('.program-card').length"), 27);
  assert.equal(await evaluate("document.querySelectorAll('.family-card').length"), 28);
  await evaluate("document.querySelector('#program-search').value='CCDF';document.querySelector('#program-search').dispatchEvent(new Event('input',{bubbles:true}))");
  await wait("document.querySelectorAll('.family-card').length===1");
  assert.match(await evaluate("document.querySelector('.family-card').textContent"), /Child-care assistance/);
  assert.equal(await evaluate("document.querySelector('.family-card .action-link')===null"), true, 'A source workflow is not an official authority filing endpoint');
  assert.equal(await evaluate("document.querySelector('#workflow-scope-CCDF')===null"), true,
    'Staff case workflow controls do not appear in the public directory');
  assert.equal(await evaluate("document.querySelector('.family-source-link')===null"), true,
    'The public directory does not expose a staff case workflow action');
  assert.equal(await evaluate("document.querySelectorAll('.program-card').length"), 0);
  assert.equal(await evaluate("document.querySelector('#routing-diagnostics')===null"), true,
    'The public directory has no fake route-check control');
  await evaluate("document.querySelector('#clear-filters').click();document.querySelector('#category-filter').value='Housing';document.querySelector('#category-filter').dispatchEvent(new Event('change',{bubbles:true}))");
  await wait("document.querySelectorAll('.family-card').length===1");
  assert.match(await evaluate("document.querySelector('.family-card').textContent"), /Section 8/);
  await evaluate("document.querySelector('#clear-filters').click();document.querySelector('#family-filter').value='PROPERTY_TAX_RELIEF';document.querySelector('#family-filter').dispatchEvent(new Event('change',{bubbles:true}))");
  await wait("document.querySelectorAll('.program-card').length===10");
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.program-card')).every(e=>e.textContent.includes('Property-tax relief'))"), true);
  await evaluate("document.querySelector('.family-view-button').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  assert.equal(await evaluate("document.activeElement.id==='listing-heading'"), true,
    await evaluate("JSON.stringify({activeTag:document.activeElement.tagName,activeId:document.activeElement.id,activeClass:document.activeElement.className})"));
  await evaluate("document.querySelector('#clear-filters').click()");
  await evaluate("document.querySelector('#program-search').value='LOOP';document.querySelector('#program-search').dispatchEvent(new Event('input',{bubbles:true}))");
  await wait("document.querySelectorAll('.program-card').length===1");
  assert.match(await evaluate("document.querySelector('.program-card').textContent"), /Longtime Owner Occupants Program/);

  await evaluate("document.querySelector('#clear-filters').click()");
  await wait("document.querySelectorAll('.program-card').length===27");
  await evaluate("document.querySelector('#program-search').value='WRAP';document.querySelector('#program-search').dispatchEvent(new Event('input',{bubbles:true}))");
  await wait("document.querySelector('.program-card.source-review')");
  assert.equal(await evaluate("document.querySelector('.program-card.source-review .action-link')===null"), true);
  await evaluate("document.querySelector('#clear-filters').click()");

  await evaluate("document.querySelector('#program-search').focus()");
  assert.equal(await evaluate("document.activeElement.id==='program-search'"), true);
  assert.equal(await evaluate("parseFloat(getComputedStyle(document.activeElement).outlineWidth)>0"), true);
  for (const width of [390, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    await wait('document.documentElement.clientWidth > 0');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `No horizontal overflow at ${width}px`);
  }
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: [`${app.baseUrl}/api/programs`] });
  await send('Page.reload');
  await wait("document.querySelector('#result-count')?.textContent==='Directory unavailable'");
  assert.equal(await evaluate("document.querySelector('#routing-diagnostics')===null"), true);
  await send('Network.setBlockedURLs', { urls: [] });
  await wait("document.querySelector('#directory-state button')");
  await evaluate("document.querySelector('#directory-state button').click()");
  await wait("document.querySelectorAll('.program-card').length===27");
  assert.equal(await evaluate("document.querySelectorAll('.family-card').length"), 28);
  for (const path of ['/apply.html', '/partner.html']) {
    await send('Page.navigate', { url: `http://maryland-demo.localhost:${new URL(app.baseUrl).port}${path}` });
    if (path === '/apply.html') {
      await wait("document.body.textContent.includes('Test information only')");
      await wait("document.querySelector('#application-number')");
      assert.match(await evaluate("document.querySelector('#development-notice').textContent"), /not connected to an employer or an official filing system/i);
      assert.doesNotMatch(await evaluate("document.querySelector('#help-line').textContent"), /\[PHONE NUMBER\]/);
      await evaluate("document.querySelector('.skip-link').focus()");
      assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true,
        'The applicant portal exposes a focusable skip link');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      assert.equal(await evaluate("document.activeElement.id"), 'app', 'The applicant skip link focuses its form');
      await evaluate("document.querySelector('#application-number').focus()");
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      assert.equal(await evaluate("document.activeElement.id"), 'applicant-code');
    } else {
      await wait("document.body.textContent.includes('Sign in to your partner account')");
      assert.equal(await evaluate("document.querySelector('#partner-id')===null"), true,
        'Visitors cannot choose an organization before partner sign-in');
      assert.match(await evaluate('document.body.textContent'), /organization’s signing key separately verifies evidence submissions/i);
      assert.match(await evaluate('document.body.textContent'), /agency records consented evidence for authorized staff review/i);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true, 'The partner portal exposes a skip link');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      assert.equal(await evaluate("document.activeElement.id"), 'app', 'The partner skip link focuses its services area');
    }
    for (const width of [390, 768, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `${path}: no horizontal overflow at ${width}px`);
    }
  }
  for (const [hostname, jurisdiction] of [
    ['maryland-demo.localhost', 'MD'],
    ['pennsylvania-demo.localhost', 'PA'],
  ]) {
    const port = new URL(app.baseUrl).port;
    await send('Page.navigate', { url: `http://${hostname}:${port}/apply.html` });
    await wait("Boolean(document.querySelector('#agency-demo-notice')) && Boolean(document.querySelector('#application-number'))");
    const applySession = await evaluate("fetch('/api/session').then(response=>response.json())");
    const configuredName = applySession.agencyName;
    const configuredColor = applySession.branding.primaryColor.toLowerCase();
    assert.ok((await evaluate("document.querySelector('#agency-title').textContent")).startsWith(configuredName));
    const disclaimer = await evaluate("document.querySelector('#agency-demo-notice').textContent");
    assert.ok(disclaimer.includes(`${jurisdiction} jurisdiction`));
    assert.match(disclaimer, /Test information only.*Do not enter real applicant information.*not an official government website/);
    assert.equal(
      await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--agency-primary').trim().toLowerCase()"),
      configuredColor,
    );
    await evaluate("document.querySelector('#application-number').focus()");
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.equal(await evaluate('document.activeElement.id'), 'applicant-code');
    for (const width of [390, 768, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `${hostname}: no horizontal overflow at ${width}px`);
    }
    await send('Page.navigate', { url: `http://${hostname}:${port}/programs/` });
    await wait(`document.querySelector('#directory-context')?.dataset.jurisdiction === ${JSON.stringify(jurisdiction)}`);
    const directorySession = await evaluate("fetch('/api/session').then(response=>response.json())");
    assert.ok((await evaluate("document.querySelector('#agency-title').textContent")).startsWith(directorySession.agencyName));
    assert.ok((await evaluate('document.title')).includes(directorySession.agencyName));
    assert.equal(await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--agency-primary').trim().toLowerCase()"),
      directorySession.branding.primaryColor.toLowerCase());
    assert.equal(await evaluate("document.querySelector('#jurisdiction-filter').value"), jurisdiction);
     assert.equal(await evaluate("document.querySelector('meta[name=\"theme-color\"]').content.toLowerCase()"),
       directorySession.branding.primaryColor.toLowerCase());
    if (jurisdiction === 'MD') {
      assert.equal(await evaluate("document.querySelectorAll('.program-card').length"), 0, 'PA listings must not be presented as MD listings');
      await evaluate("document.querySelector('#jurisdiction-filter').value='PA';document.querySelector('#jurisdiction-filter').dispatchEvent(new Event('change',{bubbles:true}))");
      assert.ok(await evaluate("document.querySelectorAll('.program-card').length > 0"), 'A helper can deliberately discover neighboring PA programs');
      await evaluate("document.querySelector('#clear-filters').click()");
      assert.equal(await evaluate("document.querySelector('#jurisdiction-filter').value"), 'PA', 'Clearing search must not silently change discovery jurisdiction');
      assert.equal(await evaluate("document.querySelector('#directory-context').dataset.agencyJurisdiction"), 'MD');
       assert.ok((await evaluate("document.querySelector('#agency-title').textContent")).startsWith(directorySession.agencyName),
         'Discovery must not switch the agency');
    }
    for (const width of [390, 768, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `${hostname}: public directory stays within ${width}px`);
    }
  }
  for (const [hostname, stateCode] of [
    ['maryland-demo.localhost', 'MD'], ['pennsylvania-demo.localhost', 'PA'],
    ['delaware-demo.localhost', 'DE'], ['district-of-columbia-demo.localhost', 'DC'],
    ['virginia-demo.localhost', 'VA'], ['california-demo.localhost', 'CA'],
    ['connecticut-demo.localhost', 'CT'], ['massachusetts-demo.localhost', 'MA'],
    ['washington-demo.localhost', 'WA'], ['oregon-demo.localhost', 'OR'],
  ]) {
    await send('Page.navigate', { url: `http://${hostname}:${new URL(app.baseUrl).port}/jurisdiction-rules.html?date=2026-11-03` });
    await wait("Boolean(document.querySelector('#rule-context h3'))");
    assert.match(await evaluate("document.querySelector('#rule-context h3').textContent"), new RegExp(`^${stateCode} ·`));
    assert.match(await evaluate("document.querySelector('#jurisdiction-count').textContent"), /10 test jurisdiction profiles/);
    assert.equal(await evaluate("document.querySelectorAll('#network-list tbody tr').length"), 10);
    await evaluate("document.querySelector('#household-size').focus()");
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.equal(await evaluate('document.activeElement.id'), 'gross-income');
    await evaluate("document.querySelector('#screen-form').requestSubmit()");
    await wait("document.querySelector('#screen-result').textContent.includes('Income screen result')");
    assert.match(await evaluate("document.querySelector('#screen-result').textContent"), /Categorical eligibility established: No/);
    if (stateCode === 'MD') assert.match(await evaluate("document.querySelector('#screen-result').textContent"), /Above.*3,607/);
    if (stateCode === 'PA') assert.match(await evaluate("document.querySelector('#screen-result').textContent"), /Within.*3,608/);
    for (const width of [390, 768, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, `${stateCode} rules: no overflow at ${width}px`);
      assert.ok(await evaluate("document.querySelector('#date-form').getBoundingClientRect().height < 220"), `${stateCode} date form stays compact at ${width}px`);
    }
  }
  await evaluate("document.querySelector('#application-date').value='2025-11-03';document.querySelector('#date-form').requestSubmit()");
  await wait("document.querySelector('#rule-context').textContent.includes('No source-checked')");
  assert.equal(await evaluate("document.querySelector('#rule-context table')===null"), true);
  assert.deepEqual(exceptions, []);
  console.log('Public browser checks passed: directory/workflows, ten jurisdiction source pages and network records, MD/PA boundary difference, missing-date refusal, keyboard navigation, and 390/768/1280px layouts.');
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
