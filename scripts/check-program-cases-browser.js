import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';

const app = await startTestServer({ clock: () => new Date() });
const browser = await browserDriver();
const temporary = await mkdtemp(join(tmpdir(), 'program-evidence-browser-'));
const { send, evaluate, wait, navigate, responsive } = browser;
const click = (text) => evaluate(`(() => {const button=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!button)throw new Error('Missing button');button.click();})()`);
const set = (id, value) => evaluate(`(() => {const input=document.getElementById(${JSON.stringify(id)});if(!input)throw new Error('Missing input');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
try {
  const signed = await app.signIn('tester');
  const cookie = signed.cookie.split('=').slice(1).join('=');
  const setStaffCookie = () => send('Network.setCookie', { name: 'ivs_session', value: cookie, url: app.baseUrl, httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  await setStaffCookie();
  await navigate(`${app.baseUrl}/program-cases.html`);
  await wait("!!document.querySelector('#package-choice')");
  await responsive('Program source-package selection');
  const packages = (await app.call('/api/program-cases/catalog')).json.packages;
  const selected = packages.find((item) => item.programCode === 'nm_medicaid');
  await set('package-choice', selected.id);
  await evaluate("document.querySelector('#package-choice').closest('form').requestSubmit()");
  await wait("!!document.querySelector('#fact-magiIncome')");
  await set('fact-magiIncome', '50000'); await set('fact-federalPovertyLevel', '100000');
  await click('Save program facts');
  await wait("/saved/i.test(document.querySelector('#page-status').textContent)");
  const row = (await app.call('/api/program-cases')).json.cases[0];
  const view = (await app.call(`/api/program-cases/${row.id}`)).json;
  await click('Issue applicant access code');
  await wait("!!document.querySelector('.pc-code')");
  const code = await evaluate("document.querySelector('.pc-code').textContent");
  await responsive('Program staff facts');
  await send('Network.deleteCookies', { name: 'ivs_session', url: app.baseUrl });
  await navigate(`${app.baseUrl}/program-cases.html?applicant=1&case=${view.id}`);
  await wait("!!document.querySelector('#person-id')");
  await set('person-id', view.personId); await set('person-code', code);
  await evaluate("document.querySelector('#person-code').closest('form').requestSubmit()");
  await wait("!!document.querySelector('#fact-magiIncome')");
  assert.equal(await evaluate("document.querySelector('#fact-federalPovertyLevel').readOnly"), true);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(x=>x.textContent==='Record staff decision')"), false);
  await set('fact-magiIncome', '90000'); await click('Save program facts');
  await wait("/saved/i.test(document.querySelector('#page-status').textContent)");
  await click('File information for review');
  await wait("document.querySelector('#page-status').textContent === 'Saved.'");
  await responsive('Program applicant facts');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await evaluate('document.activeElement?.blur()');
  await browser.screenshot('program-case-applicant-phone');

  const keys = generateKeyPairSync('ed25519');
  const partnerId = 'synthetic-browser-program-partner';
  const registered = await app.call('/api/admin/partners', { method: 'POST', body: { id: partnerId, name: 'Synthetic Program Partner',
    partnerType: 'volunteer_site', publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }) } });
  assert.equal(registered.status, 201, registered.text);
  assert.equal((await app.call('/api/consents', { method: 'POST', body: { personId: view.personId, partnerId } })).status, 201);
  const keyPath = join(temporary, 'synthetic.key');
  await writeFile(keyPath, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  await navigate(`${app.baseUrl}/partner.html`);
  await wait("!!document.querySelector('#program-evidence-case') && !!document.querySelector('#key-file')");
  await set('partner-id', partnerId);
  const document = await send('DOM.getDocument');
  const keyInput = await send('DOM.querySelector', { nodeId: document.root.nodeId, selector: '#key-file' });
  await send('DOM.setFileInputFiles', { nodeId: keyInput.nodeId, files: [keyPath] });
  await wait("document.body.textContent.includes('Key loaded in this browser')");
  await set('program-evidence-case', view.id); await set('program-evidence-program', view.programCode);
  await set('program-evidence-jurisdiction', view.jurisdictionCode); await set('program-evidence-type', 'income');
  await set('program-evidence-code', 'synthetic_income'); await set('program-evidence-date', new Date().toISOString().slice(0, 10));
  await set('program-evidence-assertions', JSON.stringify({ magiIncome: 80000 }));
  await evaluate("document.querySelector('#program-evidence-case').closest('form').requestSubmit()");
  await wait("document.body.textContent.includes('pending')");
  await responsive('Program partner evidence');
  await setStaffCookie();
  await navigate(`${app.baseUrl}/program-cases.html?case=${view.id}`);
  await wait("!!document.querySelector('[id^=partner-note-]')");
  await evaluate("document.querySelector('[id^=partner-note-]').value='Reviewed the signed synthetic income source.';document.querySelector('[id^=partner-apply-]').checked=true");
  await click('Approve evidence');
  await wait("!document.querySelector('[id^=partner-note-]')");
  assert.equal(await evaluate("document.querySelector('#fact-magiIncome').value"), '80000');
  await click('Run named-rule check');
  await wait("document.querySelector('.pc-history') && ![...document.querySelectorAll('button')].find(x=>x.textContent==='Run named-rule check')?.disabled");
  await set('decision-choice', 'approve'); await set('decision-note', 'Reviewed the source encodings, facts, and signed synthetic evidence.');
  await click('Record staff decision');
  await wait("document.body.textContent.includes('Recorded staff decision')");
  await click('Run local packet test');
  await wait("document.body.textContent.includes('SYNTHETIC-')");
  const result = (await app.call(`/api/program-cases/${view.id}`)).json;
  assert.equal(result.state, 'submitted'); assert.ok(result.history[0].solver.proof);
  assert.equal(result.partnerEvidence[0].status, 'approved');
  assert.equal(result.submissions[0].authorityReceipt, false);
  assert.match(await evaluate("document.body.textContent"), /never an authority receipt or confirmation/);
  await responsive('Program completed case');
  const cityPackage = packages.find((item) => item.programCode === 'PHL_WAGE_TAX_REFUND'
    && item.jurisdictionCode === 'phl' && item.current);
  const cityCreated = await app.call('/api/program-cases', { method: 'POST',
    body: { packageId: cityPackage.id, policyDate: '2025-01-01' } });
  assert.equal(cityCreated.status, 201, cityCreated.text);
  const cityFacts = await app.call(`/api/program-cases/${cityCreated.json.id}/facts`, {
    method: 'PUT',
    body: { version: cityCreated.json.version, facts: {
      paTaxForgivenessApproved: true,
      philadelphiaWageTaxWithheldCents: 1,
      philadelphiaCityTaxFeeDebtStatus: 'unknown',
    } },
  });
  assert.equal(cityFacts.status, 200, cityFacts.text);
  await navigate(`${app.baseUrl}/program-cases.html?case=${cityCreated.json.id}`);
  await wait("document.querySelector('#fact-philadelphiaCityTaxFeeDebtStatus')?.value==='unknown'");
  assert.match(await evaluate("document.body.textContent"), /not a denial/i);
  await click('Run named-rule check');
  await wait("/Check Philadelphia City records/.test(document.querySelector('#page-status').textContent)");
  const unresolved = (await app.call(`/api/program-cases/${cityCreated.json.id}`)).json;
  assert.equal(unresolved.state, 'draft');
  assert.equal(unresolved.decision, null);
  assert.equal(unresolved.history.length, 0);
  await responsive('Philadelphia debt status unresolved');
  await evaluate('document.activeElement?.blur()');
  await browser.screenshot('program-case-philadelphia-unresolved');
  assert.deepEqual(browser.exceptions, []);
  console.log('Program case browser passed: staff create, policy-input protection, applicant access/save/attestation, browser signing, consent-bound partner evidence, staff review/application, actual Z3 proof, human decision, synthetic submission, labels, focus and 390/768/1280px layouts.');
} finally {
  await browser.close(); await app.close(); await rm(temporary, { recursive: true, force: true });
}
