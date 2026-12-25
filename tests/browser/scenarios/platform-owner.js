// Isolated synthetic browser regression. A test-only gateway supplies the verified
// Clerk identity and SDK boundary. This does NOT test live Clerk sign-in.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../../helpers/startTestServer.js';
import { chromiumPath } from '../../../scripts/browser/chromiumPath.js';
import { createPostgresPlatformFixture } from '../../helpers/postgresPlatformFixture.js';
import { createPostgresProgramReferenceReleaseJournal } from '../../../src/rules/postgresProgramReferenceReleaseJournal.js';
import { createPostgresProgramReferenceStore } from '../../../src/rules/postgresProgramReferenceStore.js';
import { createProgramReferenceStore } from '../../../src/rules/programReferenceStore.js';

const control = await createPostgresPlatformFixture({ seedRuleSourceCatalog: true });
const postgresReferences = createPostgresProgramReferenceStore(control.pool);
const [reviewedReferences, stagedReferences] = await Promise.all([
  postgresReferences.reviewedReferences(),
  postgresReferences.staged(),
]);
const programReferenceStore = createProgramReferenceStore({
  references: reviewedReferences,
  candidates: stagedReferences.batches,
});
const platformReferenceJournal = await createPostgresProgramReferenceReleaseJournal(control.pool, {
  baseReferences: programReferenceStore.reviewedReferences(),
});
const platform = control.platform;
const app = await startTestServer({ signedIn: false, multiAgency: true, staffAuthMode: 'clerk',
  platformOwner: platform, platformReferenceDb: control.pool, platformReferenceJournal, programReferenceStore,
  clock: () => new Date() });
let identity = null;
let historyMode = 'normal';
const fixture = createServer((request, response) => {
  request.staffClerkId = identity;
  if (request.url === '/auth-build/staff-auth.js') {
    response.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    response.end("export async function waitForStaffAuth(){}; export async function signOutStaff(){location.href='/platform-owner.html'}");
    return;
  }
  if (request.url === '/api/platform/history' && historyMode !== 'normal') {
    response.writeHead(historyMode === 'error' ? 503 : 200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(historyMode === 'error' ? { message: 'Synthetic history failure' } : { events: [] }));
    return;
  }
  app.server.emit('request', request, response);
});
await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${fixture.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'platform-owner-browser-'));
const browser = spawn(chromiumPath(), [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });
let socket;
try {
  let port;
  for (let i = 0; i < 300; i++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await delay(50); }
  }
  if (!port) throw new Error('Chromium did not start.');
  const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  socket.onmessage = ({ data }) => {
    const value = JSON.parse(data);
    if (value.id) {
      const call = pending.get(value.id);
      if (!call) return;
      clearTimeout(call.timer);
      pending.delete(value.id);
      if (value.error) call.reject(new Error(value.error.message));
      else call.resolve(value.result);
    } else if (value.method === 'Runtime.exceptionThrown') exceptions.push(value.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw new Error('Browser evaluation failed.');
    return result.result?.value;
  };
  const wait = async (expression) => {
    for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await delay(50); }
    throw new Error(`UI state timed out: ${expression}`);
  };
  const navigate = async (path) => { await send('Page.navigate', { url: baseUrl + path }); };
  const key = async (key, code, windowsVirtualKeyCode) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await navigate('/platform-owner.html');
  await wait("document.querySelector('h1')?.textContent==='Platform owner access'");
  assert.equal(await evaluate("document.querySelector('#owner-setup-code')===null"), true);
  await key('Tab', 'Tab', 9);
  assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true, 'Platform administration exposes a skip link');
  await key('Enter', 'Enter', 13);
  assert.equal(await evaluate("document.activeElement.id"), 'platform-owner-app', 'The owner skip link focuses its main area');
  identity = 'user_BrowserPlatform';
  const setup = await platform.issueSetup();
  await navigate('/platform-owner.html');
  await wait("document.querySelector('#owner-setup-code')!==null");
  await evaluate(`document.querySelector('#owner-setup-code').value=${JSON.stringify(setup.code)};document.querySelector('#owner-setup-code').closest('form').requestSubmit()`);
  await wait("document.querySelector('#owner-current-agency-title')!==null");
  await wait("document.querySelector('#provider-default-voice')!==null");
  assert.equal(await evaluate("document.querySelector('.owner-provider-settings').textContent.includes('Saving a default does not connect a provider')"), true);
  assert.equal(await evaluate("document.querySelector('.owner-provider-settings').textContent.includes('Not connected to this application')"), true);
  assert.equal(await evaluate("document.querySelector('.owner-provider-settings').textContent.includes('Live delivery')"), true);
  assert.equal(await evaluate("document.querySelector('.owner-provider-settings').textContent.includes('platform_default_selection_only')"), false);
  assert.equal(await platform.hasOwner(), true);
  assert.equal(await evaluate("document.querySelector('#owner-setup-code')===null"), true);
  await wait("document.querySelector('#owner-history')?.getAttribute('aria-busy')==='false'");
  await wait("document.querySelector('.owner-currentness-results')?.getAttribute('aria-busy')==='false'");
  await wait("document.querySelector('#program-reference-currentness-results')?.getAttribute('aria-busy')==='false'");
  assert.equal(await evaluate("document.querySelectorAll('.owner-currentness-record').length>0"), true,
    'The owner can inspect unresolved installed rule versions');
  assert.equal(await evaluate("document.querySelector('#owner-program-reference-currentness-title')?.textContent"),
    'Program reference currentness');
  assert.equal(await evaluate("document.querySelector('#program-reference-currentness-results .owner-currentness-record')!==null"), true,
    'The owner can inspect unresolved program reference tables');
  assert.match(await evaluate("document.querySelector('.owner-currentness-totals')?.textContent ?? ''"),
    /Unresolved evidence or dates/);
  const selectView = async (id) => {
    await evaluate(`document.querySelector('[data-owner-view-link="${id}"]').click()`);
    await wait(`document.querySelector('[data-owner-view="${id}"]').hidden===false`);
    assert.equal(await evaluate("[...document.querySelectorAll('[data-owner-view]')].filter(panel=>getComputedStyle(panel).display!=='none').length"), 1, 'Only the selected owner task is visible');
  };
  await wait("document.querySelector('[data-owner-view=\"overview\"]').hidden===false");
  assert.equal(await evaluate("location.hash"), '#overview', 'The owner lands on the overview first');
  await wait("document.querySelector('.owner-overview-body')?.getAttribute('aria-busy')==='false'");
  assert.equal(await evaluate("document.querySelectorAll('.owner-check').length"), 4, 'The overview compares registry, stores, rules, and sign-in');
  assert.equal(await evaluate("document.querySelectorAll('.owner-check-ok').length"), 2, 'Only rules and sign-in pass when test services are not registered');
  assert.match(await evaluate("document.querySelector('.owner-check[data-check=\"agencies\"]')?.textContent ?? ''"), /services without registry records/);
  assert.match(await evaluate("document.querySelector('.owner-next-step')?.textContent ?? ''"), /Resolve services outside the agency registry/i);
  await evaluate("document.querySelector('.owner-next-step-link').click()");
  await wait("document.querySelector('[data-owner-view=\"agencies\"]').hidden===false");
  assert.equal(await evaluate("document.querySelector('#owner-current-agency-title').textContent"), 'No agency selected');
  assert.equal(await evaluate("document.querySelector('.owner-current-context').getBoundingClientRect().top < document.querySelector('.owner-agencies-card').getBoundingClientRect().top"), true, 'Current agency context appears before the directory');
  await wait("document.querySelector('.owner-agency-results')?.getAttribute('aria-busy')==='false'");
  assert.equal(await evaluate("document.querySelectorAll('.owner-agency-record-list > details').length"), 5,
    'The source-backed Pennsylvania agency records are listed separately from runtime services');
  assert.match(await evaluate("document.querySelector('.owner-agency-record-list').textContent"), /Pennsylvania Department of Human Services/);
  assert.equal(await evaluate("document.querySelector('.owner-agency-record-list').textContent.includes('Open casework')"), false);
  await evaluate("document.querySelector('.owner-agency-registration > summary').click()");
  await wait("document.querySelector('#new-agency-legal-name')!==null");
  await evaluate(`(() => {
    const form = document.querySelector('.owner-agency-registration form');
    const set = (control, value) => {
      control.value = value;
      control.dispatchEvent(new Event('input', { bubbles: true }));
      control.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set(form.querySelector('#new-agency-legal-name'), 'Fixture Agency Department');
    set(form.querySelector('#new-agency-display-name'), 'Fixture Agency');
    set(form.querySelector('input[type="url"]'), 'https://example.invalid/agency');
    set(form.querySelector('input[id$="-citation"]'), 'Agency identity test citation');
    set(form.querySelector('textarea'), 'Fixture Agency Department.');
    set(form.querySelector('input[type="date"]'), new Date().toISOString().slice(0, 10));
    form.requestSubmit();
  })()`);
  await wait("document.querySelector('.owner-agency-registration .owner-form-status')?.textContent.length>0");
  assert.match(await evaluate("document.querySelector('.owner-agency-registration .owner-form-status').textContent"), /Agency identity recorded/);
  await wait("document.querySelector('.owner-agency-results')?.getAttribute('aria-busy')==='false'");
  await wait("document.querySelector('.owner-agency-record-list')!==null||document.querySelector('.owner-history-error')!==null||document.querySelector('.owner-empty-agencies')!==null");
  assert.match(await evaluate("document.querySelector('.owner-agency-results').textContent"), /Fixture Agency/);
  assert.equal(await evaluate("document.querySelectorAll('.owner-agency-record-list > details').length"), 6);
  assert.match(await evaluate("document.querySelector('.owner-agency-record-list').textContent"), /No local agency service is attached/);
  assert.equal(await evaluate("document.querySelector('.owner-agency-record-list').textContent.includes('Open casework')"), false);
  await evaluate("document.querySelector('#owner-agency-search').value='no-matching-agency';document.querySelector('#owner-agency-search').closest('form').requestSubmit()");
  await wait("document.querySelector('.owner-empty-agencies')?.textContent.includes('No matching agency records')");
  await evaluate("document.querySelector('#owner-agency-search').value='Fixture Agency';document.querySelector('#owner-agency-search').closest('form').requestSubmit()");
  await wait("document.querySelectorAll('.owner-agency-record-list > details').length===1");
  assert.equal(await evaluate("(async()=> (await (await fetch('/api/platform/session')).json()).selectedAgency)()"), null, 'Browsing agency records does not set a casework context');
  await evaluate("document.querySelector('#owner-agency-search').value='';document.querySelector('#owner-agency-search').closest('form').requestSubmit()");
  await selectView('rules-sources');
  await wait("document.querySelector('#owner-source-title')?.textContent==='Rules and provenance registry'");
  await wait("document.querySelector('#owner-authority-title')?.textContent==='Existing SNAP and Medicaid authority register'");
  await wait("[...document.querySelectorAll('.owner-source-results')].length===2&&[...document.querySelectorAll('.owner-source-results')].every((element)=>element.getAttribute('aria-busy')==='false')");
  await wait("document.querySelector('.owner-source-count')?.textContent.includes('86 source records')");
  assert.match(await evaluate("document.querySelector('.owner-source-count').textContent"), /9 source collections indexed/);
  await evaluate(`(() => { const search=document.querySelector('#source-search'); search.value='portfolio capability atlas'; search.closest('form').requestSubmit(); })()`);
  await wait("document.querySelector('.owner-source-title')?.textContent.includes('Existing portfolio capability atlas and evidence ledger')");
  await evaluate(`(() => { const search=document.querySelector('#source-search'); const repository=document.querySelector('#source-repository'); search.value=''; repository.value='qc_platform_ag'; repository.closest('form').requestSubmit(); })()`);
  await wait("document.querySelector('.owner-source-title')?.textContent.includes('qc_platform_ag repository inventory')");
  await selectView('agencies');
  // Compare actual page markup and styles, not duplicated expected CSS values.
  // The reference contains only the public HTML shell; scripts cannot run.
  await evaluate(`(async () => {
    const markup = await (await fetch('/staff-management.html')).text();
    const frame = document.createElement('iframe');
    frame.id = 'design-reference';
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-20000px;top:0;width:100vw;height:900px;visibility:hidden;border:0';
    const loaded = new Promise(resolve => frame.onload = resolve);
    frame.srcdoc = markup.replace(/<script\\b[\\s\\S]*?<\\/script>/gi, '');
    document.body.append(frame);
    await loaded;
  })()`);
  for (const width of [390, 768, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `No overflow at ${width}px`);
    const mismatches = await evaluate(`(() => {
      const reference = document.querySelector('#design-reference').contentDocument;
      const comparisons = [
        ['.banner', '.banner', ['backgroundColor', 'borderBottomColor', 'borderBottomWidth']],
        ['.banner-inner', '.banner-inner', ['minHeight', 'paddingLeft', 'paddingRight', 'maxWidth']],
        ['.banner-title', '.banner-title', ['fontFamily', 'fontSize', 'fontWeight']],
        ['.owner-shell', '.staff-page', ['paddingLeft', 'paddingRight', 'paddingTop', 'maxWidth']],
        ['.owner-intro h1', '.staff-intro h1', ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight']],
        ['.owner-card', '.staff-card', ['backgroundColor', 'borderRadius', 'boxShadow']],
      ];
      return comparisons.flatMap(([ownerSelector, referenceSelector, properties]) => {
        const owner = document.querySelector(ownerSelector);
        const other = reference.querySelector(referenceSelector);
        if (!owner || !other) return [ownerSelector + ': missing comparison element'];
        const actual = getComputedStyle(owner);
        const expected = reference.defaultView.getComputedStyle(other);
        return properties.filter(property => actual[property] !== expected[property])
          .map(property => ownerSelector + ': ' + property + ' (' + actual[property] + ' vs ' + expected[property] + ')');
      });
    })()`);
    assert.deepEqual(mismatches, [], `Owner and staff share visual primitives at ${width}px`);
    await evaluate('window.scrollTo(0, 0)');
    await mkdir('generated-artifacts', { recursive: true });
    const shellShot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    await writeFile(`generated-artifacts/platform-owner-shell-${width}.jpg`, Buffer.from(shellShot.data, 'base64'));
    for (const view of ['overview', 'communications', 'rules-sources', 'access-history', 'agencies']) {
      await selectView(view);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${view} does not overflow at ${width}px`);
      if (width === 390) assert.equal(await evaluate("[...document.querySelectorAll('.owner-task-link')].every(link=>{const rect=link.getBoundingClientRect();return rect.left>=0&&rect.right<=innerWidth})"), true, 'All owner tasks are visible on a phone');
      const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
      await writeFile(`generated-artifacts/regression-owner-${view}-${width}.jpg`, Buffer.from(image.data, 'base64'));
    }
  }
  await evaluate("document.querySelector('#design-reference').remove()");
  await selectView('communications');
  assert.equal(await evaluate("document.querySelector('.owner-provider-disclosure').open"), false, 'Provider options are collapsed initially');
  await evaluate("document.querySelector('.owner-provider-disclosure summary').click()");
  assert.equal(await evaluate("document.querySelector('.owner-provider-disclosure').open"), true, 'All provider option details remain available');
  await evaluate("document.querySelector('#provider-default-voice').value='bandwidth';document.querySelector('#provider-default-voice').closest('.owner-provider-channel').querySelector('.owner-provider-save').click()");
  await wait("document.querySelector('#provider-default-voice').closest('.owner-provider-channel').querySelector('.owner-provider-save-status')?.textContent.includes('Platform default saved')");
  assert.equal(await evaluate("(async()=> (await (await fetch('/api/platform/contact-center-providers')).json()).channels.find(c=>c.id==='voice').selectedProviderId)()"), 'bandwidth');
  assert.equal(await evaluate("(async()=> (await (await fetch('/api/platform/contact-center-providers')).json()).liveCallingEnabled)()"), false);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.notEqual(await evaluate('getComputedStyle(document.activeElement).outlineStyle'), 'none');
  const unlabeled = await evaluate("[...document.querySelectorAll('input,select')].filter(el=>!el.labels?.length&&!el.getAttribute('aria-label')).length");
  assert.equal(unlabeled, 0);
  await evaluate("document.querySelector('.owner-provider-settings').scrollIntoView({block:'start'})");
  await delay(150);
  await mkdir('generated-artifacts', { recursive: true });
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
  await writeFile('generated-artifacts/platform-owner-console.jpg', Buffer.from(shot.data, 'base64'));
  await selectView('access-history');
  historyMode = 'error';
  await evaluate("document.querySelector('#owner-refresh-history').click()");
  await wait("document.querySelector('#owner-history')?.textContent.includes('Synthetic history failure')");
  historyMode = 'empty';
  await evaluate("document.querySelector('#owner-refresh-history').click()");
  await wait("document.querySelector('#owner-history')?.getAttribute('aria-busy')==='false'");
  assert.match(await evaluate("document.querySelector('#owner-history').textContent"), /No .*activity/i);
  historyMode = 'normal';
  await selectView('agencies');
  assert.equal(await evaluate("document.querySelector('.owner-agency-record-list').textContent.includes('Open casework')"), false);
  assert.equal(await evaluate("(async()=> (await (await fetch('/api/platform/session')).json()).selectedAgency)()"), null);
  await navigate('/platform-owner.html#communications');
  await wait("document.querySelector('[data-owner-view=\"communications\"]')?.hidden===false");
  await evaluate("document.querySelector('[data-owner-view-link=\"access-history\"]').click()");
  await wait("document.querySelector('[data-owner-view=\"access-history\"]')?.hidden===false");
  await evaluate('history.back()');
  await wait("document.querySelector('[data-owner-view=\"communications\"]')?.hidden===false");
  identity = 'user_OtherStaff';
  await navigate('/platform-owner.html');
  await wait("document.querySelector('h1')?.textContent==='Platform owner access required'");
  assert.equal(await evaluate("document.querySelector('#owner-current-agency-title')===null"), true);
  assert.deepEqual(exceptions, []);
  console.log('Platform-owner browser checks passed: setup, denied state, source-backed agency registration, no unconfigured casework action, audit history states, labels, focus, and 390/768/1280px layouts. Live Clerk sign-in not tested.');
} finally {
  socket?.close();
  const exited = once(browser, 'exit').catch(() => {});
  browser.kill('SIGTERM');
  await Promise.race([exited, delay(2500)]);
  if (browser.exitCode === null) { browser.kill('SIGKILL'); await exited; }
  await new Promise((resolve) => fixture.close(resolve));
  await app.close();
  await control.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
