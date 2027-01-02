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
  await click('Save facts');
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
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(x=>x.textContent==='Record decision')"), false);
  await set('fact-magiIncome', '90000'); await click('Save your information');
  await wait("/saved/i.test(document.querySelector('#page-status').textContent)");
  await click('Send to the agency');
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
  await click('Check the rules');
  await wait("document.querySelector('.pc-history') && ![...document.querySelectorAll('button')].find(x=>x.textContent==='Check the rules')?.disabled");
  await set('decision-choice', 'approve'); await set('decision-note', 'Reviewed the source encodings, facts, and signed synthetic evidence.');
  await click('Record decision');
  await wait("document.body.textContent.includes('Past decisions')");
  // The heading shows before the decision is saved. The packet button turns on only after the case is approved.
  await wait("[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Test the packet')?.disabled === false");
  await click('Test the packet');
  await wait("document.body.textContent.includes('SYNTHETIC-')");
  const result = (await app.call(`/api/program-cases/${view.id}`)).json;
  assert.equal(result.state, 'submitted'); assert.ok(result.history[0].solver.proof);
  assert.equal(result.evidence.length, 2);
  assert.ok(result.evidence.every((entry) => entry.status === 'approved'));
  assert.equal(result.submissions[0].authorityReceipt, false);
  assert.match(await evaluate("document.body.textContent"), /A test is never sent to an agency|This case was not sent there/);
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
  await click('Check the rules');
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

  // Both other places where staff can ask a household for more point back to what is on file.
  const decided = (await app.call(`/api/program-cases/${view.id}`)).json;
  const notice = await post(`/api/program-cases/${view.id}/notices`, { version: decided.version, kind: 'approval',
    title: 'Decision on your case', body: 'Your case was approved. You can ask for a review.', appealDeadlineOn: null });
  const { revisions: [{ checklist }] } = await post(`/api/program-cases/${view.id}/notices/${notice.id}/submit`, { revision: 1 });
  const reviewer = { as: (await app.signIn('worker')).cookie };
  await post(`/api/program-cases/${view.id}/notices/${notice.id}/review`, { revision: 1, decision: 'approve',
    note: 'Checked against the decision.', checkedParts: checklist.parts.map(({ id }) => id) }, reviewer);
  const residentView = (await app.call(`/api/person/program-cases/${view.id}`, resident)).json;
  const appeal = await post(`/api/person/program-cases/${view.id}/notices/${notice.id}/appeal`,
    { revisionId: residentView.notices[0].revisions[0].revisionId, statement: 'Please check the income you used.' }, resident);
  await post(`/api/program-case-appeals/${appeal.id}/review`, { action: 'start_review', note: 'Review started for this request.' }, reviewer);
  await navigate(`${app.baseUrl}/program-cases.html?case=${view.id}`);
  await wait("!!document.querySelector('.pc-appeal-card')");
  for (const place of ['.pc-renewal-card', '.pc-appeal-card']) {
    assert.match(await evaluate(`document.querySelector('${place} .pc-on-file-reminder')?.textContent ?? ''`),
      /Already on file: 1 verified, 0 reported but not verified, 0 not on file\. Check it before you ask/, place);
  }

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

  // Staff see what is on file before they ask, and give a reason to ask again for a fact that was verified.
  const today = new Date().toISOString().slice(0, 10);
  let onFile = await post('/api/program-cases', { packageId: selected.id, policyDate: today });
  const onFilePath = `/api/program-cases/${onFile.id}`;
  const onFileAccess = await post(`${onFilePath}/access-code`, {});
  const reporter = { as: (await app.personSignIn(onFileAccess.personId, onFileAccess.code)).cookie };
  const evidence = await post(`/api/person/program-cases/${onFile.id}/evidence`, { version: onFile.version, recordId: randomUUID(),
    evidenceCode: 'magiIncome', observedOn: new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10),
    issuedAt: new Date().toISOString(), sourceDescription: 'Pay statement', value: 41000 }, reporter);
  onFile = (await app.call(onFilePath)).json;
  await navigate(`${app.baseUrl}/program-cases.html?case=${onFile.id}`);
  await wait("!!document.querySelector('#information-on-file')");
  assert.match(await evaluate("document.querySelector('#information-on-file').textContent"),
    /0 verified, 0 reported but not verified, 1 not on file.*1 fact has evidence waiting for your review.*Nothing yet.*41,000/s);
  await post(`${onFilePath}/evidence/${evidence.id}/review`, { version: onFile.version, status: 'approved', applyAssertions: true,
    note: 'Compared with the pay statement.' });
  await navigate(`${app.baseUrl}/program-cases.html?case=${onFile.id}`);
  await wait("!!document.querySelector('#ask-magiIncome')");
  assert.match(await evaluate("document.querySelector('#information-on-file tbody').textContent"),
    /MAGI income41,000Applicant’s evidence: Pay statement.*\(45 days ago\)Verified/);
  assert.equal(await evaluate("document.querySelector('#ask-magiIncome-reason').hidden"), true);
  await click('Request information');
  assert.equal(await evaluate("document.querySelector('#information-on-file [role=alert]').textContent"), 'Choose a fact to ask for, or write what is needed.');
  await evaluate("document.querySelector('#ask-magiIncome').click()");
  assert.equal(await evaluate("document.querySelector('#ask-magiIncome-reason').hidden"), false);
  assert.equal(await evaluate("document.querySelector('#information-on-file form').checkValidity()"), false, 'a verified fact needs a reason');
  await choose('ask-magiIncome-reason', 'outdated');
  assert.equal(await evaluate("document.querySelector('#information-on-file [role=alert]').hidden"), true, 'choosing a fact clears the message');
  await responsive('Information already on file');
  await click('Request information');
  await wait("document.body.textContent.includes('Your household’s income, counted by tax-based (MAGI) rules. What we have on file is outdated.')");
  assert.match(await evaluate("document.querySelector('[aria-label=\"Case progress\"]').textContent"),
    /On file when this was sent.*1 verified, 0 reported but not verified, 0 not on file\. Asked again: MAGI income \(outdated\)\./);
  assert.equal(await evaluate("!!document.querySelector('#requested-items')"), false, 'one open request at a time');

  // A program with several household facts shows each status, on a desk screen and on a phone.
  const waterPackage = packages.find((item) => item.programCode === 'PHL_UESF' && item.current);
  let water = await post('/api/program-cases', { packageId: waterPackage.id, policyDate: today });
  const waterPath = `/api/program-cases/${water.id}`;
  const waterAccess = await post(`${waterPath}/access-code`, {});
  const waterPerson = { as: (await app.personSignIn(waterAccess.personId, waterAccess.code)).cookie };
  const reported = await app.call(`/api/person/program-cases/${water.id}/facts`, { method: 'PUT', ...waterPerson,
    body: { version: water.version, facts: { grossMonthlyIncomeCents: 185000 } } });
  assert.equal(reported.status, 200, reported.text);
  const letter = await post(`/api/person/program-cases/${water.id}/evidence`, { version: reported.json.version, recordId: randomUUID(),
    evidenceCode: 'grossMonthlyIncomeCents', observedOn: new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10),
    issuedAt: new Date().toISOString(), sourceDescription: 'Award letter', value: 192000 }, waterPerson);
  water = (await app.call(waterPath)).json;
  const checkedFacts = await app.call(`${waterPath}/facts`, { method: 'PUT', body: { version: water.version,
    facts: { ...Object.fromEntries(waterPackage.requiredFacts.map(({ name, type }) => [name, type === 'Bool' ? name === 'hasShutoffNotice' : 100])),
      grossMonthlyIncomeCents: 185000 } } });
  assert.equal(checkedFacts.status, 200, checkedFacts.text);
  assert.ok(letter.id);
  await navigate(`${app.baseUrl}/program-cases.html?case=${water.id}`);
  await wait("document.querySelectorAll('#information-on-file tbody tr').length===4");
  const list = await evaluate("document.querySelector('#information-on-file').textContent");
  assert.match(list, /3 verified, 1 reported but not verified, 0 not on file/);
  assert.match(list, /Gross monthly income\$1,850\.00/);
  assert.match(list, /Waiting for your review: \$1,920\.00/);
  assert.doesNotMatch(list, /Fpl/i, 'the poverty guideline is not a household fact');
  for (const [name, width] of [['information-on-file', 1280], ['information-on-file-phone', 390]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: width < 500 });
    await evaluate("document.activeElement?.blur();document.querySelector('#information-on-file').scrollIntoView()");
    await browser.screenshot(name);
  }

  // One emergency order moves the due date on an open request. Staff check the count first, and the case says why it moved.
  const inDays = (count) => new Date(Date.now() + count * 86400000).toISOString().slice(0, 10);
  const lateCase = await post('/api/program-cases', { packageId: selected.id, policyDate: today });
  await post(`/api/program-cases/${lateCase.id}/information-requests`, { version: lateCase.version, items: ['A recent pay statement.'],
    dueOn: inDays(10), responsibleParty: 'applicant' });
  // Review requests that load slowly must not draw the page again over a form someone has started.
  const { identifier: slowRequests } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const load = window.fetch;
    window.fetch = async (path, init) => { if (String(path) === '/api/program-case-appeals') await new Promise((done) => setTimeout(done, 700)); return load(path, init); }; })()` });
  await navigate(`${app.baseUrl}/program-cases.html#emergency-orders`);
  await wait("!!document.querySelector('#emergency-order-form')");
  await set('order-title', 'Started before the page finished');
  await new Promise((done) => setTimeout(done, 1200));
  assert.equal(await evaluate("document.querySelector('#order-title')?.value"), 'Started before the page finished');
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: slowRequests });
  await evaluate("document.querySelector('.pc-order-new > summary').click()");
  for (const [id, value] of [['order-title', 'Executive Order 26-08'], ['order-issued-by', 'Governor'], ['order-issued-on', today],
    ['order-source', 'https://example.gov/orders/26-08'], ['order-reason', 'Flooding closed county offices.'],
    ['order-due-from', today], ['order-due-through', inDays(30)], ['order-new-due', inDays(60)]]) await set(id, value);
  const tick = (name, value) => evaluate(`document.querySelector('input[name="${name}"][value="${value}"]').click()`);
  assert.equal(await evaluate("document.querySelector('#order-snap-reference').closest('fieldset').hidden"), true);
  await tick('families', 'SNAP');
  assert.equal(await evaluate("document.querySelector('#order-snap-reference').closest('fieldset').hidden"), false, 'SNAP asks for the federal approval');
  assert.match(await evaluate("document.querySelector('#order-snap-reference').closest('fieldset').textContent"), /Only the Food and Nutrition Service can waive one\. 7 CFR 272\.3\(c\)/);
  await tick('families', 'MEDICAID'); await tick('kinds', 'information_request');
  await responsive('Emergency order form');
  await click('Check which dates this moves');
  await wait("document.querySelector('.pc-order-result').textContent.includes('This moves 1 due date to')");
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 2350, deviceScaleFactor: 1, mobile: false });
  await evaluate("document.activeElement?.blur();document.querySelector('.pc-emergency-orders').scrollIntoView()");
  await browser.screenshot('emergency-order-form');
  await click('Record the order and move 1 due date');
  await wait("document.querySelector('.pc-order-card')?.textContent.includes('1 due date moved to')");
  assert.match(await evaluate("document.querySelector('.pc-order-card').textContent"), /In force.*Flooding closed county offices\..*\(1 information request\).*Record the federal approval for Food assistance \(SNAP\)/s);
  await responsive('Recorded emergency order');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate("document.activeElement?.blur();document.querySelector('.pc-emergency-orders').scrollIntoView()");
  await browser.screenshot('emergency-orders');
  await navigate(`${app.baseUrl}/program-cases.html?case=${lateCase.id}`);
  await wait("!!document.querySelector('.pc-due-date-moved')");
  assert.match(await evaluate("document.querySelector('.pc-due-date-moved').textContent"),
    /^Due date moved from .+ to .+Executive Order 26-08, issued by Governor on .+\. Flooding closed county offices\. Read the order$/);
  await responsive('Case with a moved due date');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await evaluate("document.activeElement?.blur();document.querySelector('.pc-due-date-moved').closest('section').scrollIntoView()");
  await browser.screenshot('emergency-order-on-case');
  assert.deepEqual(browser.exceptions, []);
  console.log('Program case browser passed: staff create, information on file before a request, an emergency order that moves a due date, policy-input protection, real person access-code sign-in, applicant facts/attestation/evidence submission, server-verified partner signature and consent, shared staff review/application, actual Z3 proof, human decision, test submission, labels, focus and 390/768/1280px layouts.');
} finally {
  await browser.close(); await app.close();
}
