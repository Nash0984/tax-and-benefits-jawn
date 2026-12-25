import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../../helpers/startTestServer.js';
import { chromiumPath } from '../../../scripts/browser/chromiumPath.js';
import { waitForCondition } from '../../../scripts/browser/waitForCondition.js';

const app = await startTestServer({ aiProviderAdapters: [{
  id: 'synthetic-evidence', displayName: 'Synthetic Evidence Reviewer',
  capabilities: ['text', 'vision', 'structured-output'], tasks: ['income_extraction', 'explanation'],
  validateModelId: (id) => id === 'synthetic-v1',
  generate: async ({ schemaVersion }) => schemaVersion === 'policy-impact-assistance-v1'
    ? { schemaVersion, summary: 'The synthetic scenarios show the expected policy version difference.', flags: [] }
    : { schemaVersion, summary: 'Review the cited income and benefit derivation.', flags: [] },
  extractIncomeEvidence: async () => ({ schemaVersion: 'income-extraction-v1', items: [{
    documentIndex: 0, grossPayCents: 110000, payFrequency: 'monthly',
    payPeriodStart: '2026-10-01', payPeriodEnd: '2026-10-31', payDate: '2026-10-31', confidence: 0.99, pageNumber: 1,
  }] }),
}] });
const profile = await mkdtemp(join(tmpdir(), 'income-browser-'));
const uploadPath = join(profile, 'synthetic-pay.png');
await writeFile(uploadPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7b8AAAAASUVORK5CYII=', 'base64'));
const browser = spawn(chromiumPath(), [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });
let socket;
try {
  const configured = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    revision: 0, enabled: true, clientReference: null,
    profiles: [{ profileId: 'evidence', providerId: 'synthetic-evidence', modelId: 'synthetic-v1', enabled: true }],
    taskRoutes: { explanation: 'evidence', document_assistance: null, income_extraction: 'evidence', translation: null },
  } });
  assert.equal(configured.status, 200, configured.text);
  const applicant = await app.applicantSession('4826');
  const staff = await app.signIn('tester');
  let port;
  for (let i = 0; i < 300; i++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await delay(50); }
  }
  assert.ok(port, 'Chromium starts');
  const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error(message.error.message)); else entry.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)); }, 20000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(`Browser evaluation failed: ${expression}`);
    return result.result?.value;
  };
  const wait = async (expression, attempts = 250) => {
    await waitForCondition(evaluate, expression, { attempts })
      .catch(async (error) => { throw new Error(`${error.message}\n${await evaluate('document.body.innerText')}`); });
  };
  const setCookie = async (cookie) => {
    const index = cookie.indexOf('=');
    await send('Network.setCookie', { url: app.baseUrl, name: cookie.slice(0, index), value: cookie.slice(index + 1),
      httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  };
  const checkWidths = async () => {
    for (const width of [390, 768, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
      assert.equal(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'), true, `No overflow at ${width}px`);
    }
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await setCookie(applicant.cookie);
  await send('Page.navigate', { url: `${app.baseUrl}/apply.html` });
  await wait("document.querySelector('input[value=docs]')!==null");
  await evaluate("document.querySelector('input[value=docs]').click()");
  assert.match(await evaluate("document.querySelector('.consent-panel').textContent"), /Synthetic Evidence Reviewer/);
  await checkWidths();
  await evaluate("document.querySelector('#income-consent').click();document.querySelector('#app form').requestSubmit()");
  await wait("document.querySelector('input[type=file]')!==null");
  const document = await send('DOM.getDocument');
  const fileNode = await send('DOM.querySelector', { nodeId: document.root.nodeId, selector: 'input[type=file]' });
  await send('DOM.setFileInputFiles', { nodeId: fileNode.nodeId, files: [uploadPath] });
  await wait("document.querySelector('.file-list')?.textContent.includes('Added')");
  await evaluate("document.querySelector('#app form').requestSubmit()");
  await wait("document.querySelector('#app h1')?.textContent==='Review the information before sending'");
  await evaluate("document.querySelector('#app form').requestSubmit()");
  await wait("document.querySelector('#app h1')?.textContent==='Your pay information was saved for staff review'");
  await evaluate("[...document.querySelectorAll('#app button')].find(b=>b.textContent==='Withdraw processing permission').click()");
  await wait("document.querySelector('#app')?.textContent.includes('Permission has been withdrawn')");
  await evaluate("document.querySelector('#renew-income-consent').click();document.querySelector('#renew-income-consent').closest('form').requestSubmit()");
  await wait("document.querySelector('#app')?.textContent.includes('Your current notice is accepted')");
  const caseId = app.caseIdFor('4826');
  const detail = await app.call(`/api/cases/${caseId}`);
  assert.equal(detail.json.status, 'needs_confirmation');
  assert.equal(detail.json.incomeVerification.status, 'unknown');
  assert.equal(detail.json.incomeVerification.evidence.rulesEvaluation.llmStatus, 'completed');
  await setCookie(staff.cookie);
  await send('Page.navigate', { url: `${app.baseUrl}/caseworker.html#case-${caseId}` });
  await wait("document.querySelector('#detail')?.textContent.includes('Candidate')");
  assert.match(await evaluate("document.querySelector('#detail').textContent"), /not verified|unverified/i);
  await checkWidths();
  await evaluate("document.querySelector('#income-evidence-attested').click();document.querySelector('#statement-amount').closest('form').requestSubmit()");
  await wait("document.querySelector('#detail')?.textContent.includes('Ready to decide')");
  await evaluate("[...document.querySelectorAll('#detail button')].find(b=>b.textContent==='Evaluate rules and configured AI assistance').click()");
  await wait("document.querySelector('#rules-engine-status')?.textContent.includes('AI assistance: Summary recorded')");
  assert.match(await evaluate("document.querySelector('#rules-engine-status').textContent"), /Different-result check: No different result was possible/);
  assert.equal(await evaluate("document.querySelector('#policy-control-link')?.hidden"), false);
  await send('Page.navigate', { url: `${app.baseUrl}/policy-admin.html` });
  // The form is in the page from the start, so wait for the current policy to load into it.
  await wait("Boolean(document.querySelector('#policy-json')?.value)");
  await checkWidths();
  await evaluate(`(() => {
    const input=document.querySelector('#policy-json');
    const policy=JSON.parse(input.value);
    policy.id='snap-fy2028-browser-test';
    policy.effective={from:'2027-10-01',to:'2028-09-30'};
    policy.grossMonthlyIncomeLimit.bySize['1']+=5;
    policy.sources=[{title:'Synthetic UI-test source; not independently verified',url:'https://www.ecfr.gov/current/title-7/section/273.9'}];
    input.value=JSON.stringify(policy);input.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('#stage-form').requestSubmit();
  })()`);
  await wait("document.querySelector('#revision-list')?.textContent.includes('snap-fy2028-browser-test — staged')");
  await evaluate("[...document.querySelectorAll('#revision-list button')].find(b=>b.textContent==='Run impact test').click()");
  // The impact test solves every example in Z3 for both versions, so allow a slow machine a minute.
  await wait("document.querySelector('#revision-list')?.textContent.includes('snap-fy2028-browser-test — tested')", 1200);
  await evaluate("[...document.querySelectorAll('#revision-list button')].find(b=>b.textContent==='Open latest test evidence').click()");
  await wait("document.querySelector('#revision-list')?.textContent.includes('Impact test completed')");
  await evaluate(`(() => {
    const card=[...document.querySelectorAll('.policy-card')].find(c=>c.textContent.includes('snap-fy2028-browser-test — tested'));
    card.querySelector('input[type=checkbox]').click();
    card.querySelector('textarea').value='Reviewed the policy sources and approved the synthetic scenario results.';
    card.querySelector('form').requestSubmit();
  })()`);
  await wait("document.querySelector('#revision-list')?.textContent.includes('snap-fy2028-browser-test — activated')");
  await mkdir('generated-artifacts', { recursive: true });
  const screenshot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
  await writeFile('generated-artifacts/income-staff-review.jpg', Buffer.from(screenshot.data, 'base64'));
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM decisions').get().n, 0, 'No AI or solver action makes a final decision.');
  assert.equal((await app.call('/api/audit/verify')).json.ok, true);
  assert.deepEqual(exceptions, []);
  console.log('Income browser checks passed: named-provider consent, actual upload, extraction candidate, Z3 + optional LLM, staff confirmation, audit links, human decision gate, and 390/768/1280px layouts.');
} finally {
  socket?.close();
  const exited = once(browser, 'exit').catch(() => {});
  browser.kill('SIGTERM');
  await Promise.race([exited, delay(2500)]);
  if (browser.exitCode === null) { browser.kill('SIGKILL'); await exited; }
  await app.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
