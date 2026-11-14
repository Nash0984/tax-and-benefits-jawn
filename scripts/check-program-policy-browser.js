import assert from 'node:assert/strict';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';

const app = await startTestServer();
const browser = await browserDriver();
const { send, evaluate, wait, navigate, responsive } = browser;
const set = (selector, value) => evaluate(`(() => { const e=document.querySelector(${JSON.stringify(selector)});
  if(!e)throw Error('Missing field'); e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true})); })()`);
const click = (label) => evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(label)});
  if(!b)throw Error('Missing button'); b.click(); })()`);
try {
  const login = await app.signIn('tester');
  await send('Network.setCookie', { name: 'ivs_session', value: login.cookie.split('=').slice(1).join('='),
    url: app.baseUrl, httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  const pkg = (await app.call('/api/program-cases/catalog')).json.packages.find((item) => item.programCode === 'nm_medicaid');
  await navigate(`${app.baseUrl}/programs/`);
  await wait("!!document.querySelector('#workflow-scope-MEDICAID')");
  assert.equal(await evaluate("document.querySelector('#workflow-scope-MEDICAID').value"), '');
  await set('#workflow-scope-MEDICAID', pkg.jurisdictionCode);
  assert.equal(await evaluate("document.querySelector('#workflow-scope-MEDICAID').value"), pkg.jurisdictionCode);
  assert.equal(await evaluate(`Array.from(document.querySelector('#workflow-source-MEDICAID').options).some(o=>o.value===${JSON.stringify(pkg.id)})`), true,
    await evaluate("JSON.stringify(Array.from(document.querySelector('#workflow-source-MEDICAID').options).map(o=>o.value))"));
  await set('#workflow-source-MEDICAID', pkg.id);
  assert.equal(await evaluate("document.querySelector('#workflow-source-MEDICAID').value"), pkg.id);
  await responsive('National source workflow discovery');
  assert.equal(await evaluate("document.querySelector('#workflow-source-MEDICAID').value"), pkg.id, 'Source selection survives responsive layout changes');
  await evaluate("document.querySelector('#workflow-scope-MEDICAID').closest('.family-source-workflow').querySelector('a').click()");
  try { await wait(`document.querySelector('#package-choice')?.value===${JSON.stringify(pkg.id)}`); }
  catch (error) {
    console.error(await evaluate("JSON.stringify({path:location.pathname,selected:document.querySelector('#package-choice')?.value,status:document.querySelector('#page-status')?.textContent,heading:document.querySelector('h1')?.textContent})"));
    throw error;
  }
  assert.equal((await app.call('/api/program-cases')).json.cases.length, 0, 'Launching selects a source but never creates a case');
  let view = (await app.call('/api/program-cases', { method: 'POST', body: { packageId: pkg.id, policyDate: '2026-03-01' } })).json;
  const path = `/api/program-cases/${view.id}`;
  view = (await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version,
    facts: { magiIncome: 100000, federalPovertyLevel: 100000 } } })).json;
  view = (await app.call(`${path}/evaluate`, { method: 'POST', body: { version: view.version } })).json;
  view = (await app.call(`${path}/decision`, { method: 'POST', body: { version: view.version,
    decision: 'approve', note: 'Retain this synthetic human reason after policy changes.', manualRulesReviewed: false } })).json;
  await navigate(`${app.baseUrl}/program-policy.html`);
  await wait("document.querySelector('#package-select')?.options.length>1");
  await set('#package-select', pkg.id);
  await set('#policy-label', 'Browser dated policy');
  await set('#effective-from', '2026-01-01');
  await set('#parameter-federalPovertyLevel', '100000');
  await set('#citation', 'Synthetic test source reference retaining the cited original rules.');
  await set('#stage-reason', 'Exercise dated activation and stale-case safety in a real browser.');
  await responsive('Policy source and stage form');
  await evaluate("document.querySelector('#stage-form').requestSubmit()");
  await wait("!!document.querySelector('.pp-scenario')");
  await set('[aria-label=\"Scenario 1 name\"]', 'Source boundary included');
  await set('[aria-label=\"Scenario 2 name\"]', 'One unit above excluded');
  await set('#scenario-0-magiIncome', '138000');
  await set('#scenario-1-magiIncome', '138001');
  await set('[aria-label=\"Scenario 1 expected outcome\"]', '0');
  await set('[aria-label=\"Scenario 2 expected outcome\"]', '1');
  assert.match(await evaluate("document.querySelector('[aria-label=\"Scenario 1 expected outcome\"]').selectedOptions[0].textContent"), /checks met/);
  await click('Run Z3 boundary test');
  await wait("!!document.querySelector('[id^=\"review-\"]')");
  await responsive('Policy proof and activation');
  await evaluate("document.querySelector('[id^=\"review-\"]').checked=true");
  await click('Explicitly activate this version');
  await wait("document.querySelector('[data-status=\"active\"]')");
  const policies = (await app.call('/api/program-cases/policies')).json.policies;
  assert.equal(policies[0].status, 'active');
  assert.ok(policies[0].tests[0].results.every((item) => item.passed && item.solver.proof));
  await browser.screenshot('program-policy-active');
  await navigate(`${app.baseUrl}/program-cases.html?case=${view.id}`);
  await wait("[...document.querySelectorAll('button')].some(e=>e.textContent.startsWith('Bind available version'))");
  await evaluate("[...document.querySelectorAll('button')].find(e=>e.textContent.startsWith('Bind available version')).click()");
  await wait("document.querySelector('#fact-federalPovertyLevel')?.readOnly===true");
  assert.match(await evaluate('document.body.textContent'), /Retain this synthetic human reason/);
  const updated = (await app.call(path)).json;
  assert.equal(updated.state, 'draft'); assert.equal(updated.decision, null);
  assert.equal(updated.decisions.length, 1); assert.equal(updated.history[0].current, false);
  await responsive('Case policy binding and retained human decisions');
  await browser.screenshot('program-case-policy-bound');
  assert.deepEqual(browser.exceptions, []);
  console.log('Program policy browser passed: stage, typed boundary scenarios, actual Z3 proof, human activation, explicit rebind, protected parameters, retained human reasons and 390/768/1280px checks.');
} finally { await browser.close(); await app.close(); }
