import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { canonicalJson } from '../../../src/partners/canonicalJson.js';
import { createProgramReferenceStore } from '../../../src/rules/programReferenceStore.js';
import { startTestServer } from '../../helpers/startTestServer.js';
import { browserDriver } from '../../../scripts/browser/driver.js';

const app = await startTestServer({
  clock: () => new Date(), programReferenceStore: createProgramReferenceStore({ candidates: [] }),
});
const browser = await browserDriver();
const { send, evaluate, wait, navigate, responsive } = browser;
const click = (text) => evaluate(`(() => {const button=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!button)throw new Error('Missing button');button.click();})()`);
const set = (id, value) => evaluate(`(() => {const input=document.getElementById(${JSON.stringify(id)});if(!input)throw new Error('Missing input');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
const choose = (id, value) => evaluate(`(() => {const input=document.getElementById(${JSON.stringify(id)});if(!input)throw new Error('Missing select');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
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
  await choose('case-evidence-fact', 'magiIncome');
  await set('case-evidence-value', '90000');
  await set('case-evidence-date', '2026-11-09');
  await set('case-evidence-source', 'November income statement');
  await evaluate("document.querySelector('.pc-case-evidence-review-form').requestSubmit()");
  await wait("document.body.textContent.includes('Your submission · pending')");
  await responsive('Resident case evidence');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
  await evaluate('document.activeElement?.blur()');
  await browser.screenshot('program-case-applicant-phone');

  const keys = generateKeyPairSync('ed25519');
  const partnerId = 'synthetic-browser-program-partner';
  const registered = await app.call('/api/admin/partners', { method: 'POST', body: { id: partnerId, name: 'Synthetic Program Partner',
    partnerType: 'volunteer_site', publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }) } });
  assert.equal(registered.status, 201, registered.text);
  assert.equal((await app.call('/api/consents', { method: 'POST', body: { personId: view.personId, partnerId } })).status, 201);
  const partnerRecord = {
    schemaVersion: 'program-evidence-v1', recordId: randomUUID(), partnerId, caseId: view.id,
    programCode: view.programCode, jurisdictionCode: view.jurisdictionCode, evidenceType: 'income',
    evidenceCode: 'synthetic_income', observedOn: new Date().toISOString().slice(0, 10),
    issuedAt: new Date().toISOString(), assertions: { magiIncome: 80000 },
  };
  const partnerSignature = sign(null, Buffer.from(canonicalJson(partnerRecord)), keys.privateKey).toString('base64');
  const partnerSubmission = await app.call('/api/partner/program-evidence', {
    method: 'POST', anonymous: true, body: { record: partnerRecord, signature: partnerSignature },
  });
  assert.equal(partnerSubmission.status, 201, partnerSubmission.text);
  assert.equal(partnerSubmission.json.status, 'pending');
  await setStaffCookie();
  await navigate(`${app.baseUrl}/program-cases.html?case=${view.id}`);
  await wait("document.querySelectorAll('[id^=evidence-note-]').length===2");
  const approveEvidence = async (source, note) => {
    await evaluate(`(() => {const card=[...document.querySelectorAll('.pc-case-evidence-row')].find(x=>x.querySelector('strong')?.textContent.includes(${JSON.stringify(source)}));if(!card)throw new Error('Missing '+${JSON.stringify(source)}+' evidence');card.querySelector('[id^=evidence-note-]').value=${JSON.stringify(note)};card.querySelector('[id^=evidence-apply-]').checked=true;[...card.querySelectorAll('button')].find(x=>x.textContent.trim()==='Approve evidence').click();})()`);
    await wait(`!([...document.querySelectorAll('.pc-case-evidence-row')].find(x=>x.querySelector('strong')?.textContent.includes(${JSON.stringify(source)}))?.querySelector('[id^=evidence-note-]'))`);
  };
  await approveEvidence('Resident', 'Compared the applicant report with its source.');
  await approveEvidence('Community partner', 'Reviewed the signed synthetic income source.');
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
  assert.equal(result.evidence.length, 2);
  assert.ok(result.evidence.every((entry) => entry.status === 'approved'));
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
  const lifelinePackage = packages.find((item) => item.title === 'Lifeline income check' && item.current);
  for (const [policyDate, shown] of [['2026-12-31', false], ['2027-01-01', true]]) {
    const created = await app.call('/api/program-cases', { method: 'POST', body: { packageId: lifelinePackage.id, policyDate } });
    assert.equal(created.status, 201, created.text);
    await navigate(`${app.baseUrl}/program-cases.html?case=${created.json.id}`);
    await wait("!!document.querySelector('#fact-programHouseholdSize')");
    assert.equal(await evaluate("document.body.textContent.includes('This uses the 2026 figures, carried into 2027.')"), shown,
      `the ${policyDate} case ${shown ? 'says' : 'does not say'} it uses carried figures`);
  }
  await responsive('Case on figures carried into 2027');

  // Staff see that a 2027 adult Medicaid renewal still needs the community engagement check, though its income passes.
  const post = async (path, body, options = {}) => {
    const response = await app.call(path, { method: 'POST', body, ...options });
    assert.ok([200, 201].includes(response.status), response.text);
    return response.json;
  };
  const access = await post(`/api/program-cases/${view.id}/access-code`, {});
  const resident = { as: (await app.personSignIn(access.personId, access.code)).cookie };
  const residentReports = `/api/person/program-cases/${view.id}/lifecycle-events`;
  const draft = await post(residentReports, { eventType: 'renewal' }, resident);
  const saved = await app.call(`${residentReports}/${draft.id}`, { method: 'PUT', ...resident,
    body: { version: draft.version, effectiveOn: '2027-01-01', summary: 'Income is the same.', facts: { magiIncome: 50000 } } });
  assert.equal(saved.status, 200, saved.text);
  const sent = await post(`${residentReports}/${draft.id}/submit`, { version: saved.json.version }, resident);
  await post(`/api/program-cases/${view.id}/lifecycle-events/${draft.id}/evaluate`, { version: sent.version });
  await setStaffCookie();
  await navigate(`${app.baseUrl}/program-cases.html?case=${view.id}`);
  await wait("!!document.querySelector('.pc-renewal-evaluation .message-warning')");
  assert.match(await evaluate("document.querySelector('.pc-renewal-evaluation .message-warning').textContent"),
    /Staff must check this before finishing the renewal.*community engagement requirement has not been checked for this NM renewal.*435\.557\(c\)/s);
  await responsive('Renewal that needs the community engagement check');

  // The same notice stands beside the staff decision on a 2027 application, and not on an earlier one.
  for (const [policyDate, shown] of [['2026-12-31', false], ['2027-01-01', true]]) {
    const application = await post('/api/program-cases', { packageId: selected.id, policyDate });
    await navigate(`${app.baseUrl}/program-cases.html?case=${application.id}`);
    await wait("!!document.querySelector('#decision-choice')");
    const notice = await evaluate("document.querySelector('#staff-review-reasons')?.textContent ?? ''");
    if (shown) assert.match(notice, /Staff must check this before deciding.*community engagement requirement has not been checked for this NM application.*435\.557\(c\)/s);
    else assert.equal(notice, '');
  }
  await responsive('Application that needs the community engagement check');

  // Staff on a tax credit case are told what the check leaves out. A case dated before tax year 2026 has no note.
  const creditPackage = packages.find((item) => item.programCode === 'TAX_EITC' && item.current);
  for (const [policyDate, shown] of [['2025-12-31', false], ['2026-12-26', true]]) {
    const creditCase = await post('/api/program-cases', { packageId: creditPackage.id, policyDate });
    await navigate(`${app.baseUrl}/program-cases.html?case=${creditCase.id}`);
    await wait("!!document.querySelector('#decision-choice')");
    const notes = await evaluate("[...document.querySelectorAll('.pc-staff-note')].map((note) => note.textContent)");
    assert.equal(notes.length, shown ? 1 : 0, `the ${policyDate} case ${shown ? 'shows' : 'does not show'} the refund rule note`);
    if (shown) assert.match(notes[0], /does not cover the IRS rule.*Do not ask for citizenship or immigration documents.*refunded portion of the Earned Income Tax Credit.*T\.D\. 10064.*26 CFR § 1\.32-4/s);
  }
  await responsive('Tax credit case with the refund rule note');
  await evaluate('document.activeElement?.blur()');
  await browser.screenshot('program-case-tax-credit-refund-note');
  assert.deepEqual(browser.exceptions, []);
  console.log('Program case browser passed: staff create, policy-input protection, real person access-code sign-in, applicant facts/attestation/evidence submission, server-verified partner signature and consent, shared staff review/application, actual Z3 proof, human decision, test submission, labels, focus and 390/768/1280px layouts.');
} finally {
  await browser.close(); await app.close();
}
