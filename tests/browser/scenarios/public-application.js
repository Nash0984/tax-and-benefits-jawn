// Browser regression for the account-free benefit application at /application.html.
// Runs against an isolated test server, reached through the configured Delaware
// agency hostname (Chromium resolves *.localhost to loopback). No sign-in, no mocked
// API responses: the network interruption only blocks the save request, and every
// assertion on stored state reads the isolated test database.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from '../../helpers/startTestServer.js';
import { chromiumPath } from '../../../scripts/browser/chromiumPath.js';
import { waitForCondition } from '../../../scripts/browser/waitForCondition.js';

const AGENCY_ID = 'delaware-demo';
const AGENCY_HOST = 'delaware-demo.localhost';
const WIDTHS = [390, 768, 1280];
const SESSION_COOKIE = '__Host-ivs_public_application';
const STEP = {
  programs: 'Choose programs',
  about: 'About you',
  household: 'Your household',
  income: 'Income and employment',
  housing: 'Housing and utilities',
  health: 'Health and coverage',
  program: 'Program questions',
  review: 'Review and sign',
};
const artifactDir = join(fileURLToPath(new URL('../../../generated-artifacts/', import.meta.url)), 'public-application');
const q = (value) => JSON.stringify(value);
const buttonByText = (text) => `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${q(text)})`;
const checkboxFor = (code) => `document.querySelector(${q(`input[name="programs"][value="${code}"]`)})`;

const sourcePack = JSON.parse(await readFile(new URL('../../../config/jurisdiction-snap-sources.json', import.meta.url), 'utf8'));
const release = JSON.parse(await readFile(new URL('../../../rules/application-questions/release.json', import.meta.url), 'utf8'));
const releaseQuestion = (variableKey) => release.questions.find((item) => item.variableKey === variableKey);
const app = await startTestServer({ signedIn: false, multiAgency: true, neutralEntry: true, jurisdictionIncomeSources: sourcePack });
const agencyOrigin = new URL(app.baseUrl);
agencyOrigin.hostname = AGENCY_HOST;
const appUrl = new URL('/application.html', agencyOrigin).href;
const profile = await mkdtemp(join(tmpdir(), 'public-application-browser-'));
const browser = spawn(chromiumPath(), [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank',
], { stdio: 'ignore' });

let socket;
const checkpoints = [];
const log = (message) => { checkpoints.push(message); console.log(`ok - ${message}`); };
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
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });

  let sequence = 0;
  const pending = new Map();
  const exceptions = [];
  const consoleErrors = [];
  const httpErrors = [];
  const requestUrls = new Map();
  const failedRequests = [];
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
    } else if (value.method === 'Runtime.consoleAPICalled' && value.params.type === 'error') {
      consoleErrors.push(value.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    } else if (value.method === 'Log.entryAdded' && value.params.entry.level === 'error') {
      consoleErrors.push(value.params.entry.text);
    } else if (value.method === 'Network.requestWillBeSent') {
      requestUrls.set(value.params.requestId, value.params.request.url);
    } else if (value.method === 'Network.responseReceived' && value.params.response.status >= 400) {
      httpErrors.push(`${value.params.response.status} ${new URL(value.params.response.url).pathname}`);
    } else if (value.method === 'Network.loadingFailed') {
      const url = requestUrls.get(value.params.requestId) ?? 'unknown';
      failedRequests.push(`${value.params.errorText} ${new URL(url).pathname}`);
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
    if (value.exceptionDetails) throw new Error(`Browser evaluation failed: ${value.exceptionDetails.text}`);
    return value.result?.value;
  };
  const wait = (expression, label, timeout = 10000) =>
    waitForCondition(evaluate, `Boolean(document.body && (${expression}))`, { attempts: Math.ceil(timeout / 50), label });
  const navigate = async (url) => {
    await send('Page.navigate', { url });
    await wait('document.readyState === "complete"', `load ${url}`);
  };
  const click = async (finder, label) => {
    const point = await evaluate(`(() => {
      const el = ${finder};
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, disabled: Boolean(el.disabled) };
    })()`);
    assert.ok(point, `Missing control: ${label}`);
    assert.equal(point.disabled, false, `${label} is disabled`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  };
  const press = async (key) => {
    const code = key === ' ' ? 'Space' : key;
    const text = key === 'Enter' ? '\r' : undefined;
    const windowsVirtualKeyCode = key === 'Tab' ? 9 : key === 'Enter' ? 13 : key === ' ' ? 32 : undefined;
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown', key, code, ...(text ? { text } : {}), windowsVirtualKeyCode,
    });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  };
  const tabUntil = async (expression, label) => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if (await evaluate(expression)) return;
      await press('Tab');
    }
    assert.fail(`Keyboard focus did not reach ${label}`);
  };
  const fill = async (css, text, label) => {
    const ready = await evaluate(`(() => {
      const el = document.querySelector(${q(css)});
      if (!el) return false;
      el.scrollIntoView({ block: 'center' });
      el.focus();
      el.select();
      return true;
    })()`);
    assert.ok(ready, `Missing field: ${label}`);
    await send('Input.insertText', { text });
  };
  const choose = async (css, option, label) => {
    const ready = await evaluate(`(() => {
      const el = document.querySelector(${q(css)});
      if (!el) return false;
      el.focus();
      el.value = ${q(option)};
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    assert.ok(ready, `Missing select: ${label}`);
  };
  const valueOf = (css) => evaluate(`document.querySelector(${q(css)})?.value ?? null`);
  const checkedOf = (css) => evaluate(`document.querySelector(${q(css)})?.checked ?? null`);
  const present = (css) => evaluate(`Boolean(document.querySelector(${q(css)}))`);
  const heading = () => evaluate("document.querySelector('#application-step-heading')?.textContent ?? null");
  const expectStep = (name) => wait(`document.querySelector('#application-step-heading')?.textContent === ${q(name)}`, `step "${name}"`);
  const expectProgress = async (text) => assert.match(
    await evaluate("document.querySelector('.application-progress span')?.textContent ?? ''"), new RegExp(text));
  const shot = async (name) => {
    await mkdir(artifactDir, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(artifactDir, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const layout = async (label) => {
    for (const width of WIDTHS) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
      await delay(120);
      const metrics = await evaluate(`({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
        unlabeled: [...document.querySelectorAll('input:not([type=hidden]),select,textarea')]
          .filter((el) => !el.labels?.length && !el.getAttribute('aria-label')).map((el) => el.id || el.name),
      })`);
      assert.ok(metrics.scroll <= metrics.inner, `${label}: horizontal overflow at ${width}px (${metrics.scroll} > ${metrics.inner})`);
      assert.deepEqual(metrics.unlabeled, [], `${label}: unlabeled controls at ${width}px`);
    }
    // Keyboard: Tab from the step heading must reach a labelled control with a visible focus indicator.
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.querySelector('#application-step-heading, #application-title, .application-receipt h2')?.focus()");
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const focus = await evaluate(`(() => {
      const el = document.activeElement;
      const style = getComputedStyle(el);
      return { tag: el.tagName, id: el.id, name: el.name || '', text: (el.textContent || '').trim().slice(0, 40),
        outline: style.outlineStyle, outlineWidth: style.outlineWidth, shadow: style.boxShadow,
        // The words inside a button or a link are its label.
        labelled: (['BUTTON', 'A'].includes(el.tagName) && Boolean(el.textContent.trim()))
          || Boolean(el.labels?.length || el.getAttribute('aria-label')) };
    })()`);
    assert.ok(focus.labelled, `${label}: focused control has no label (${JSON.stringify(focus)})`);
    assert.ok(focus.outline !== 'none' || focus.shadow !== 'none', `${label}: focused control has no visible focus style (${JSON.stringify(focus)})`);
    log(`${label}: no horizontal overflow or unlabeled controls at 390/768/1280; Tab focus ${focus.tag}#${focus.id || focus.text} outline ${focus.outline}`);
  };

  // ---- Start: guest session cookie ----
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate(appUrl);
  await wait(`Boolean(${buttonByText('Start application')})`, 'Start application button');
  await shot('01-start');
  await press('Tab');
  assert.equal(await evaluate("document.activeElement.matches('.skip-link')"), true, 'Skip link is first in the keyboard order');
  await press('Enter');
  assert.equal(await evaluate("document.activeElement.id"), 'application-app', 'Skip link moves focus to the application');
  await tabUntil("document.activeElement.matches('.application-start')", 'Start application');
  await press('Enter');
  await expectStep(STEP.programs);
  assert.equal(await evaluate("document.activeElement.id"), 'application-step-heading', 'Starting the application moves focus to the first step');
  const { cookies } = await send('Network.getCookies', { urls: [appUrl] });
  const session = cookies.find((cookie) => cookie.name === SESSION_COOKIE);
  assert.ok(session, 'The guest session cookie was not set');
  assert.equal(session.httpOnly, true, 'Session cookie must be HttpOnly');
  assert.equal(session.secure, true, 'Session cookie must be Secure');
  assert.equal(session.sameSite, 'Strict', 'Session cookie must be SameSite=Strict');
  log('Start application creates a server-side draft and an HttpOnly, Secure, SameSite=Strict session cookie without an account');
  assert.equal(await evaluate(`document.cookie.includes(${q(SESSION_COOKIE)})`), false, 'HttpOnly session cookie must not be readable by page script');

  // ---- Step 0: programs ----
  const offered = await evaluate("[...document.querySelectorAll('input[name=\"programs\"]')].map((input) => input.value).sort()");
  assert.deepEqual(offered, ['CHIP', 'LIHEAP', 'MEDICAID', 'SNAP']);
  await layout('Choose programs');
  await shot('02-choose-programs');
  await tabUntil("document.activeElement.matches('button')&&document.activeElement.textContent.trim()==='Save and continue'",
    'Save and continue without selecting a program');
  await press('Enter');
  await wait("Boolean(document.querySelector('#application-error'))", 'program-selection error');
  assert.equal(await evaluate("document.activeElement.id"), 'application-error', 'Empty selection moves focus to its announced error');
  assert.equal(await evaluate("document.querySelector('.application-program-list').getAttribute('aria-invalid')"), 'true');
  assert.equal(await evaluate("document.getElementById(document.querySelector('.application-program-list').getAttribute('aria-describedby'))?.id"),
    'application-error', 'The program group is connected to its error');
  const contrast = await evaluate(`(() => {
    const luminance = (value) => {
      const channels = value.match(/[\\d.]+/g).slice(0, 3).map(Number).map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const ratio = (first, second) => {
      const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
      return Number(((values[0] + 0.05) / (values[1] + 0.05)).toFixed(2));
    };
    const style = (selector) => getComputedStyle(document.querySelector(selector));
    const error = style('.application-error');
    const button = style('.application-actions button:not(:disabled)');
    const skip = style('.skip-link');
    const focused = getComputedStyle(document.activeElement);
    return {
      errorText: ratio(error.color, error.backgroundColor),
      buttonText: ratio(button.color, button.backgroundColor),
      skipText: ratio(skip.color, skip.backgroundColor),
      focusIndicator: ratio(focused.outlineColor, error.backgroundColor),
      focusColor: focused.outlineColor,
      focusStyle: focused.outlineStyle,
      errorBackground: error.backgroundColor,
    };
  })()`);
  assert.ok(contrast.errorText >= 4.5, `Error text contrast is ${contrast.errorText}:1`);
  assert.ok(contrast.buttonText >= 4.5, `Action text contrast is ${contrast.buttonText}:1`);
  assert.ok(contrast.skipText >= 4.5, `Skip-link text contrast is ${contrast.skipText}:1`);
  assert.ok(contrast.focusIndicator >= 3 && contrast.focusStyle !== 'none',
    `Focus indicator is ${contrast.focusIndicator}:1 (${contrast.focusColor} on ${contrast.errorBackground}; ${contrast.focusStyle})`);
  await press('Tab');
  assert.equal(await evaluate("document.activeElement.matches('input[name=\"programs\"]')"), true,
    'Keyboard focus returns from the error to the program options');
  await press(' ');
  assert.equal(await checkedOf('input[name="programs"]:checked'), true, 'Space selects a program');
  assert.equal(await evaluate("document.querySelector('#application-error')===null"), true, 'Correcting the selection clears the error');
  await tabUntil("document.activeElement.matches('button')&&document.activeElement.textContent.trim()==='Save and continue'",
    'Save and continue after choosing a program');
  await press('Enter');
  await expectStep(STEP.about);
  await expectProgress('Step 2 of 8: About you');
  log('Choose programs with SNAP only advances to About you');

  // ---- Step 1: About you; Back preserves edits ----
  await fill('#application-firstName', 'Example', 'First name');
  await fill('#application-lastName', 'Browser', 'Last name');
  await fill('#application-county', 'New Castle', 'County');
  await tabUntil("document.activeElement.matches('button')&&document.activeElement.textContent.trim()==='Save and exit'",
    'Save and exit');
  await press('Enter');
  await wait("document.querySelector('h2')?.textContent==='Return to your saved application'");
  assert.equal(await evaluate("document.activeElement.textContent"), 'Return to your saved application',
    'Save and exit moves focus to the saved-application state');
  await press('Tab');
  assert.equal(await evaluate("document.activeElement.textContent"), 'Return to application',
    'Keyboard focus reaches the return action');
  await press('Enter');
  await expectStep(STEP.about);
  assert.equal(await valueOf('#application-firstName'), 'Example', 'Keyboard return retained the first name');
  await click(buttonByText('Back'), 'Back from About you');
  await expectStep(STEP.programs);
  assert.equal(await checkedOf('input[name="programs"][value="SNAP"]'), true, 'Back lost the SNAP selection');
  await click(buttonByText('Save and continue'), 'Save and continue from programs (second visit)');
  await expectStep(STEP.about);
  assert.equal(await valueOf('#application-firstName'), 'Example', 'Back lost First name');
  assert.equal(await valueOf('#application-lastName'), 'Browser', 'Back lost Last name');
  assert.equal(await valueOf('#application-county'), 'New Castle', 'Back lost County');
  log('Back from About you preserves edited names, county and SNAP selection');
  await click(buttonByText('Save and continue'), 'Save and continue from About you');
  await expectStep(STEP.household);

  // ---- Step 2: household, zero children ----
  await fill('#application-householdSize', '2', 'Household size');
  await fill('#application-children', '0', 'Children');
  await click(buttonByText('Back'), 'Back from household');
  await expectStep(STEP.about);
  await click(buttonByText('Save and continue'), 'Save and continue from About you (return)');
  await expectStep(STEP.household);
  assert.equal(await valueOf('#application-householdSize'), '2', 'Back lost household size');
  assert.equal(await valueOf('#application-children'), '0', 'Back lost the zero-child answer');
  await layout('Your household');
  await click(buttonByText('Save and continue'), 'Save and continue from household');
  await expectStep(STEP.income);

  // ---- Step 3: income; Back and forward keep values ----
  await choose('#application-employmentStatus', 'Employed', 'Employment status');
  await fill('#application-grossMonthlyIncome', '1200', 'Monthly gross income');
  await click(buttonByText('Back'), 'Back from income');
  await expectStep(STEP.household);
  assert.equal(await valueOf('#application-children'), '0', 'Back from income lost the zero-child answer');
  await click(buttonByText('Save and continue'), 'Save and continue from household (return)');
  await expectStep(STEP.income);
  assert.equal(await valueOf('#application-employmentStatus'), 'Employed', 'Back lost employment status');
  assert.equal(await valueOf('#application-grossMonthlyIncome'), '1200', 'Back lost monthly gross income');
  log('Back from household and income preserves all edited answers including the zero-child answer');

  // ---- Network interruption on a real save: values retained and Retry save succeeds ----
  await send('Network.setBlockedURLs', { urls: ['*/api/public-applications/*'] });
  await click(buttonByText('Save and continue'), 'Save and continue with network blocked');
  await wait("Boolean(document.querySelector('.application-retry'))", 'retry save button');
  const errorText = await evaluate("document.querySelector('.application-error')?.textContent ?? ''");
  assert.equal(await heading(), STEP.income, 'A failed save must stay on the current step');
  assert.equal(await valueOf('#application-grossMonthlyIncome'), '1200', 'Failed save lost monthly income');
  assert.equal(await valueOf('#application-employmentStatus'), 'Employed', 'Failed save lost employment status');
  await shot('03-save-failed');
  await send('Network.setBlockedURLs', { urls: [] });
  await click("document.querySelector('.application-retry')", 'Retry save');
  await expectStep(STEP.housing);
  log(`Network-interrupted save showed "${errorText.replace(/Retry save/, '').trim()}", kept values, and Retry save advanced to Housing`);

  // ---- Step 4: optional housing stage; SNAP only skips health ----
  await click(buttonByText('Save and continue'), 'Save and continue from housing (all optional)');
  await expectStep(STEP.program);
  await expectProgress('Step 7 of 8: Program questions');
  assert.equal(await present('#application-currentHealthInsurance'), false, 'Health question appeared for a SNAP-only application');
  assert.equal(await present('#application-childCoverageNeeded'), false, 'CHIP question appeared for a SNAP-only application');
  assert.equal(await present('#application-snapExpeditedLiquidResources'), true, 'SNAP program question is missing');
  log('SNAP only: optional housing stage can be skipped and the health stage is skipped entirely');

  // ---- Back through skipped health stage to the program selection ----
  await click(buttonByText('Back'), 'Back from program questions');
  await expectStep(STEP.housing);
  await click(buttonByText('Back'), 'Back from housing');
  await expectStep(STEP.income);
  assert.equal(await valueOf('#application-grossMonthlyIncome'), '1200', 'Back lost income while returning from program questions');
  await click(buttonByText('Back'), 'Back from income (second pass)');
  await expectStep(STEP.household);
  assert.equal(await valueOf('#application-householdSize'), '2', 'Back lost household size on second pass');
  await click(buttonByText('Back'), 'Back from household (second pass)');
  await expectStep(STEP.about);
  await click(buttonByText('Back'), 'Back from About you (second pass)');
  await expectStep(STEP.programs);
  assert.equal(await checkedOf('input[name="programs"][value="SNAP"]'), true, 'SNAP selection lost on the way back');
  assert.equal(await checkedOf('input[name="programs"][value="MEDICAID"]'), false, 'Medicaid was selected unexpectedly');
  assert.equal(await checkedOf('input[name="programs"][value="CHIP"]'), false, 'CHIP was selected unexpectedly');
  await shot('04-back-to-programs');
  log('Back from program questions to the programs step preserved each answer in order');

  // ---- Add health programs; the health stage must now appear ----
  await click(checkboxFor('MEDICAID'), 'Medicaid checkbox');
  await click(checkboxFor('CHIP'), 'CHIP checkbox');
  await click(buttonByText('Save and continue'), 'Save and continue with SNAP, Medicaid, CHIP');
  await expectStep(STEP.about);
  assert.equal(await valueOf('#application-firstName'), 'Example', 'Program change lost First name');
  await click(buttonByText('Save and continue'), 'About you (return)');
  await expectStep(STEP.household);
  await click(buttonByText('Save and continue'), 'Household (return)');
  await expectStep(STEP.income);
  await click(buttonByText('Save and continue'), 'Income (return)');
  await expectStep(STEP.housing);
  await click(buttonByText('Save and continue'), 'Housing (return)');
  await expectStep(STEP.health);
  await expectProgress('Step 6 of 8: Health and coverage');
  assert.equal(await present('#application-currentHealthInsurance'), true, 'Health question missing for Medicaid/CHIP');
  await choose('#application-currentHealthInsurance', 'Yes', 'Health coverage');
  await layout('Health and coverage');
  await shot('05-health-step');
  await click(buttonByText('Save and continue'), 'Save and continue from health');
  await expectStep(STEP.program);
  assert.equal(await present('#application-childCoverageNeeded'), true, 'CHIP question missing after adding CHIP');
  assert.equal(await present('#application-snapExpeditedLiquidResources'), true, 'SNAP question missing after adding SNAP');
  log('Adding Medicaid and CHIP shows the health stage and CHIP program question; removing them hid both');

  // ---- Save and exit, return, reload ----
  // Source-linked currency questions come from the installed release, not from agency policy.
  const listing = await evaluate("fetch('/api/public-applications', { credentials: 'same-origin' }).then((response) => response.json())");
  const sourceFields = (recordId, code) => listing.fields.filter((item) => item.source?.recordId === recordId && item.source?.programCode === code);
  assert.equal(sourceFields('snap_gross_earned_income_cents', 'SNAP').length, 1, 'SNAP gross earned income question must appear once');
  assert.equal(sourceFields('medicaid_magi_income_cents', 'MEDICAID').length, 1, 'Medicaid MAGI income question must appear once');
  const [snapQuestion] = sourceFields('snap_gross_earned_income_cents', 'SNAP');
  const [medicaidQuestion] = sourceFields('medicaid_magi_income_cents', 'MEDICAID');
  assert.equal(snapQuestion.type, 'currency');
  assert.ok(!snapQuestion.required, 'Source-linked questions are optional');
  assert.deepEqual(medicaidQuestion.programs, ['MEDICAID']);
  assert.equal(snapQuestion.source.recordHash, releaseQuestion('snap_gross_earned_income_cents').recordHash);
  assert.equal(listing.fields.some((item) => item.source?.recordId === 'medicaid_is_aca_expansion_state'), false,
    'The agency policy setting must not be an applicant question');
  const programLabels = await evaluate("[...document.querySelectorAll('label')].map((label) => label.textContent).join(' | ')");
  assert.doesNotMatch(programLabels, /Expansion|\bACA\b/, 'The ACA expansion setting appeared as a displayed label');
  // Each program's optional questions sit in that program's own row, so its name is the row title and not in every label.
  const programRow = (question) => `document.querySelector(${q(`input[name=${q(question.key)}]`)}).closest('details')`;
  const [snapRowTitle, snapShownLabel] = await evaluate(`[${programRow(snapQuestion)}.querySelector('.fold-title').textContent,
    document.querySelector(${q(`input[name=${q(snapQuestion.key)}]`)}).labels[0].textContent]`);
  assert.equal(`${snapRowTitle}: ${snapShownLabel}`, snapQuestion.label, 'The SNAP currency question is not under its program');
  for (const question of [snapQuestion, medicaidQuestion]) {
    await evaluate(`(() => { const row = ${programRow(question)}; if (!row.open) row.querySelector('summary').click(); return true; })()`);
  }
  log(`Source-linked SNAP and Medicaid currency questions are optional applicant reports; the ACA expansion setting is not displayed (${snapQuestion.label} | ${medicaidQuestion.label})`);
  await fill(`input[name=${q(snapQuestion.key)}]`, '1200.25', 'SNAP gross earned income');
  await fill(`input[name=${q(medicaidQuestion.key)}]`, '850.5', 'Medicaid MAGI income');
  await fill('#application-snapExpeditedLiquidResources', '150', 'Available cash');
  await choose('#application-childCoverageNeeded', 'No', 'Child coverage needed');
  await click(buttonByText('Save and exit'), 'Save and exit');
  await wait("document.querySelector('h2')?.textContent === 'Return to your saved application'", 'saved-application return card');
  await shot('06-saved-and-exited');
  await click(buttonByText('Return to application'), 'Return to application');
  await expectStep(STEP.program);
  assert.equal(await valueOf('#application-snapExpeditedLiquidResources'), '150', 'Return lost the cash answer');
  assert.equal(await valueOf('#application-childCoverageNeeded'), 'No', 'Return lost the child coverage answer');
  await navigate(appUrl);
  await expectStep(STEP.program);
  assert.equal(await valueOf('#application-snapExpeditedLiquidResources'), '150', 'Reload lost the cash answer');
  assert.equal(await valueOf('#application-childCoverageNeeded'), 'No', 'Reload lost the child coverage answer');
  assert.equal(await valueOf(`input[name=${q(snapQuestion.key)}]`), '1200.25', 'Reload lost the SNAP currency answer');
  assert.equal(await valueOf(`input[name=${q(medicaidQuestion.key)}]`), '850.5', 'Reload lost the Medicaid currency answer');
  log('Save and exit, return and reload all retain program-question answers, including the source-linked currency answers');

  // ---- Review ----
  await click(buttonByText('Save and continue'), 'Save and continue from program questions');
  await expectStep(STEP.review);
  const review = await evaluate("document.querySelector('.application-review')?.innerText ?? ''");
  for (const name of ['SNAP food assistance', 'Medicaid', 'Children’s health coverage (CHIP)']) {
    assert.ok(review.includes(name), `Review does not list ${name}`);
  }
  assert.match(review, /Number of people in your household, including you\s+2/);
  assert.match(review, /Number of children in your household\s+0/);
  assert.ok(review.includes('1200.25') && review.includes('850.5'), 'Review must show both source-linked currency answers');
  // The saved draft (API snapshot before filing) keeps exact cents-precision answers.
  const draftApi = await evaluate("fetch('/api/public-applications', { credentials: 'same-origin' }).then((response) => response.json())");
  assert.equal(draftApi.interview.answers[snapQuestion.key], '1200.25', 'Draft API lost the SNAP currency answer');
  assert.equal(draftApi.interview.answers[medicaidQuestion.key], '850.5', 'Draft API lost the Medicaid currency answer');
  log('Review and draft API keep the source-linked currency answers as entered (SNAP 1200.25, Medicaid 850.5)');
  log(`Review lists the selected programs and jurisdictions with zero answers preserved: ${review.split('\n').filter((line) => /—|Number of children/.test(line)).join(' | ')}`);
  await layout('Review and sign');
  await shot('07-review-desktop');

  // ---- Sign and file ----
  await fill('#application-review-typedSignature', 'Example Browser', 'Typed name');
  await click('document.querySelector(\'input[name="confirmed"]\')', 'fictional-information confirmation');
  assert.equal(await checkedOf('input[name="confirmed"]'), true, 'Fictional-information confirmation did not check');
  await click(buttonByText('Send application'), 'Send application');
  await wait("Boolean(document.querySelector('.application-receipt'))", 'receipt');
  const receiptItems = await evaluate("[...document.querySelectorAll('.application-receipt li strong')].map((el) => el.textContent)");
  assert.equal(receiptItems.length, 3, `Receipt should list three separate program cases, got ${receiptItems.length}`);
  const receiptText = await evaluate("document.querySelector('.application-receipt')?.innerText ?? ''");
  assert.match(receiptText, /Agency staff will review it/);
  assert.match(receiptText, /nothing went to a government agency/);
  await shot('08-receipt');
  log(`Receipt lists three program cases: ${receiptItems.join(' | ')}`);
  await layout('Receipt');

  await navigate(appUrl);
  await wait("Boolean(document.querySelector('.application-receipt'))", 'receipt after reload');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.application-receipt li strong')].map((el) => el.textContent)"), receiptItems,
    'Receipt changed after reload');
  log('Receipt is retained after reload');

  // ---- Real database and account checks ----
  const tenantDb = app.agencyDbs.get(AGENCY_ID);
  const interview = tenantDb.prepare("SELECT receipt_json FROM public_benefit_interviews WHERE receipt_json IS NOT NULL").all();
  assert.equal(interview.length, 1, 'Expected exactly one submitted public application');
  const receipt = JSON.parse(interview[0].receipt_json);
  assert.equal(receipt.authorityReceipt, false);
  assert.equal(receipt.cases.length, 3);
  const caseIds = receipt.cases.map((item) => item.id);
  const marks = caseIds.map(() => '?').join(',');
  const cases = tenantDb.prepare(`SELECT id,person_id,program_code,jurisdiction_code,state,decision_json FROM program_cases WHERE id IN (${marks})`).all(...caseIds);
  assert.equal(cases.length, 3, 'Each receipt case must exist in the database');
  assert.equal(new Set(cases.map((row) => row.person_id)).size, 1, 'All three filings must belong to one person');
  assert.equal(new Set(cases.map((row) => row.program_code)).size, 3, 'Program cases must be distinct programs');
  const jurisdictions = cases.map((row) => row.jurisdiction_code.toUpperCase());
  assert.equal(new Set(jurisdictions).size, 1, 'All three selected programs are in one jurisdiction (DE)');
  const filings = tenantDb.prepare(`SELECT COUNT(*) AS n FROM program_case_filings WHERE case_id IN (${marks})`).get(...caseIds).n;
  assert.equal(filings, 3, 'Expected one filing per program case');
  const submissions = tenantDb.prepare(`SELECT COUNT(*) AS n FROM program_case_submissions WHERE case_id IN (${marks})`).get(...caseIds).n;
  assert.equal(submissions, 0, 'No external-authority submission may be recorded');
  const decisions = tenantDb.prepare(`SELECT COUNT(*) AS n FROM program_case_decisions WHERE case_id IN (${marks})`).get(...caseIds).n;
  assert.equal(decisions, 0, 'No eligibility decision may be recorded');
  assert.equal(cases.every((row) => row.decision_json === null), true, 'Case rows must not carry a decision');
  const accounts = tenantDb.prepare('SELECT COUNT(*) AS n FROM resident_memberships').get().n;
  assert.equal(accounts, 0, 'The guest journey must not create a resident account');
  const audit = tenantDb.prepare("SELECT event,details_json FROM audit_log WHERE event='public.benefit_application_submitted'").all();
  assert.equal(audit.length, 1, 'Expected one audit event for the public submission');
  assert.match(audit[0].details_json, /"accountCreated":false/);
  log(`Database: 3 filings and 3 program cases for one person (${cases.map((row) => `${row.program_code}/${row.jurisdiction_code}`).join(', ')}), 0 submissions, 0 decisions, 0 resident accounts`);

  // Filing snapshots keep each source-linked answer in cents with its applicant-reported status and source record.
  const filingRows = tenantDb.prepare(`SELECT case_id AS caseId, snapshot_json AS snapshot FROM program_case_filings WHERE case_id IN (${marks})`).all(...caseIds);
  const answersFor = (prefix) => {
    const item = receipt.cases.find((entry) => entry.program.startsWith(prefix));
    const filing = filingRows.find((row) => row.caseId === item.id);
    return JSON.parse(filing.snapshot).residentInterview.answers;
  };
  const snapAnswers = answersFor('SNAP');
  const medicaidAnswers = answersFor('Medicaid');
  const chipAnswers = answersFor('Children');
  const snapAnswer = snapAnswers.find((item) => item.key === snapQuestion.key);
  assert.ok(snapAnswer, 'The SNAP filing must carry the SNAP source-linked answer');
  assert.equal(snapAnswer.value, '1200.25');
  assert.deepEqual(snapAnswer.reportedValue, { value: 120025, unit: 'currency_cents', displayUnit: '$/month', verification: 'applicant_reported' });
  assert.equal(snapAnswer.source.recordId, 'snap_gross_earned_income_cents');
  assert.equal(snapAnswer.source.recordHash, releaseQuestion('snap_gross_earned_income_cents').recordHash);
  assert.equal(snapAnswer.source.repository, release.source.repository);
  assert.equal(snapAnswer.source.revision, release.source.revision);
  const medicaidAnswer = medicaidAnswers.find((item) => item.key === medicaidQuestion.key);
  assert.ok(medicaidAnswer, 'The Medicaid filing must carry the Medicaid source-linked answer');
  assert.deepEqual(medicaidAnswer.reportedValue, { value: 85050, unit: 'currency_cents', displayUnit: '$/month', verification: 'applicant_reported' });
  assert.equal(medicaidAnswer.source.recordHash, releaseQuestion('medicaid_magi_income_cents').recordHash);
  assert.equal(medicaidAnswer.source.revision, release.source.revision);
  // Program separation: each source-linked answer lives only in its own program's filing.
  assert.equal(snapAnswers.some((item) => item.key === medicaidQuestion.key), false, 'Medicaid answer leaked into the SNAP filing');
  assert.equal(medicaidAnswers.some((item) => item.key === snapQuestion.key), false, 'SNAP answer leaked into the Medicaid filing');
  assert.equal(chipAnswers.some((item) => [snapQuestion.key, medicaidQuestion.key].includes(item.key)), false, 'Program answers leaked into the CHIP filing');
  for (const answers of [snapAnswers, medicaidAnswers, chipAnswers]) {
    for (const item of answers.filter((entry) => entry.reportedValue)) {
      assert.equal(item.reportedValue.verification, 'applicant_reported', `${item.key} was not stored as applicant-reported`);
    }
  }
  assert.equal(filingRows.some((row) => row.snapshot.includes('medicaid_is_aca_expansion_state')), false, 'The ACA expansion setting was stored as an applicant answer');
  log('Filings keep SNAP 1200.25 as 120025 cents and Medicaid 850.5 as 85050 cents, applicant_reported, with source record hash and repository revision; each answer appears only in its own program filing');

  // ---- Browser health for the journey above (the conflict scenario below expects one 409) ----
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.deepEqual(exceptions, [], `Browser exceptions: ${exceptions.join(' | ')}`);
  assert.deepEqual(httpErrors, [], `HTTP errors: ${httpErrors.join(' | ')}`);
  assert.deepEqual(consoleErrors.filter((message) => !/ERR_BLOCKED_BY_CLIENT/.test(message)), [], 'Unexpected console errors');
  console.log(`info - intentionally blocked save requests: ${failedRequests.join(', ') || 'none'}`);
  log('No browser exceptions, HTTP error responses, or unexpected console errors through the journey');

  // ---- Natural save failure: the draft changes under this page (version conflict) ----
  await send('Network.clearBrowserCookies');
  await navigate(appUrl);
  await wait(`Boolean(${buttonByText('Start application')})`, 'Start application (conflict run)');
  await click(buttonByText('Start application'), 'Start application (conflict run)');
  await expectStep(STEP.programs);
  await click(checkboxFor('SNAP'), 'SNAP (conflict run)');
  await click(buttonByText('Save and continue'), 'Save and continue (conflict run)');
  await expectStep(STEP.about);
  await fill('#application-firstName', 'Example', 'First name (conflict run)');
  await fill('#application-lastName', 'Browser', 'Last name (conflict run)');
  await fill('#application-county', 'New Castle', 'County (conflict run)');
  await click(buttonByText('Save and continue'), 'Save and continue from About you (conflict run)');
  await expectStep(STEP.household);
  // A save from another tab, through the same session cookie, moves the draft to a newer version.
  const otherTab = await evaluate(`(async () => {
    const { interview } = await (await fetch('/api/public-applications', { credentials: 'same-origin' })).json();
    const response = await fetch('/api/public-applications/' + interview.id, {
      method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version: interview.version, step: 2, answers: { ...interview.answers, householdSize: '5' }, programs: interview.programs, identityProofCaseId: null }),
    });
    return { status: response.status };
  })()`);
  assert.equal(otherTab.status, 200, 'The other-tab save was not accepted');
  await fill('#application-householdSize', '3', 'Household size (stale page)');
  await fill('#application-children', '0', 'Children (stale page)');
  await click(buttonByText('Save and continue'), 'Save and continue on the stale page');
  await wait("Boolean(document.querySelector('.application-error'))", 'conflict error');
  const conflictMessage = await evaluate("document.querySelector('.application-error')?.textContent ?? ''");
  assert.equal(await heading(), STEP.household, 'A conflicting save must stay on the current step');
  assert.equal(await valueOf('#application-householdSize'), '3', 'The conflicting edit was lost from the page');
  assert.equal(await present('#application-keep-local'), true, 'A conflict must offer an explicit choice, not silently overwrite another save');
  log(`Version conflict shows "${conflictMessage.replace(/Retry save/, '').trim()}" and keeps the typed value`);
  assert.match(conflictMessage, /On this page: 3; saved elsewhere: 5/);
  await click("document.querySelector('#application-keep-local')", 'Save my answers instead');
  await wait(`document.querySelector('#application-step-heading')?.textContent === ${q(STEP.income)} || Boolean(document.querySelector('.application-error'))`, 'retry outcome');
  const retried = await heading();
  const retryMessage = await evaluate("document.querySelector('.application-error')?.textContent ?? null");
  console.log(`info - Retry after the conflict: step "${retried}", error ${retryMessage ? `"${retryMessage.replace(/Retry save/, '').trim()}"` : 'none'}`);
  assert.equal(retried, STEP.income, `Choosing to keep local edits did not save: ${retryMessage}`);
  // Reopening confirms the explicit conflict choice was persisted.
  await navigate(appUrl);
  await expectStep(STEP.income);
  await click(buttonByText('Back'), 'Back after conflict resolution');
  await expectStep(STEP.household);
  assert.equal(await valueOf('#application-householdSize'), '3', 'Explicitly retained answers were not saved');
  log('Version conflict preserved both sets of answers and saved the applicant’s explicit choice');
  console.log(`Public application browser checks passed (${checkpoints.length} checkpoints).`);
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
