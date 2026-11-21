import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { browserDriver } from './browser/driver.js';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { seedPartnerEvaluation } from '../tests/helpers/partnerEvaluationFixture.js';
import { createQcCorrectionService } from '../src/eligibility/qcCorrectionService.js';
import { readQcPlatformRelease } from '../src/eligibility/qcPlatformReleaseAdapter.js';
import { createProgramReferenceReleaseJournal, scopeForReference } from '../src/rules/programReferenceReleaseJournal.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';

const referenceDb = new DatabaseSync(':memory:');
const app = await startTestServer({ multiAgency: true, programReferenceStore: createProgramReferenceStore(referenceDb, { candidates: [] }) });
let browser;
const suggestions = '/api/program-reference-suggestions';
const gap = { program: 'LIFELINE', key: 'income-authority', layer: 'federal', jurisdiction: 'US',
  basis: 'federal-poverty-percent', policyDate: '2026-11-21' };
const casePath = '/api/program-cases';
const qcPath = '/api/eligibility-qc-corrections';
const get = async (path) => {
  const response = await app.call(path);
  assert.equal(response.status, 200, response.text);
  return response.json;
};
const post = async (path, body) => {
  const response = await app.call(path, { method: 'POST', body });
  assert.ok(response.status === 200 || response.status === 201, response.text);
  return response.json;
};

async function seedQcFollowUps() {
  const member = (username) => app.db.prepare('SELECT id FROM staff_users WHERE username=?').get(username).id;
  const service = createQcCorrectionService({ db: app.db, agencyId: 'synthetic-demo', stateCode: 'MD', enabled: true });
  service.bindSource({ source: 'qc_platform', sourceAgency: 'demo-state', serviceAlias: 'qc-test-service' });
  const supervisorId = member('tester');
  assert.equal(service.changeSupervisorGrant(supervisorId, true), true);
  const { packages } = await get(`${casePath}/catalog`);
  const packageId = packages.find((item) => item.programCode === 'SNAP' && item.jurisdictionCode === 'US').id;
  for (const reviewNo of ['269990', '269991', '269992']) {
    const scope = { sourceAgency: 'demo-state', sourceCaseId: randomUUID(), releaseId: randomUUID(), sourceCaseNumber: `FIX-${reviewNo}` };
    const finding = await readQcPlatformRelease({ ...scope, query: async () => ({ rows: [{
      ...scope, reviewNo, sampleMonth: '2025-10', round: 1, item8: 3, authorizedCents: '19800', varianceCents: '10000',
      sendRecordedAt: '2025-12-01T00:00:00.000Z', inputHash: 'a'.repeat(64), ruleSetHash: 'b'.repeat(64), releaseHash: 'c'.repeat(64),
      trace: [{ id: 'qc.amount', value: 10000, citation: 'FNS-380-1 Item 10' }, { id: 'qc.chosen_allot', value: 29800 }],
    }] }) });
    const { id: caseId } = await post(casePath, { packageId, policyDate: '2025-10-01' });
    const { id } = service.importFinding({ finding, caseId, supervisorId });
    if (reviewNo === '269992') {
      await post(`${qcPath}/${id}/assign`, { version: 1, workerId: member('worker'), instructions: 'Verify the sampled month.' });
    }
  }
}

try {
  const { references } = await get('/api/program-references');
  const reference = references.find(({ id }) => id === 'ctc-irs-2026-v1');
  for (const section of ['First', 'Second']) {
    await post(suggestions, { referenceId: reference.id, contentHash: reference.contentHash,
      sourceCitation: `${section} synthetic citation`, suggestion: `${section} distinct correction concern.` });
  }
  const journal = createProgramReferenceReleaseJournal(app.db, 'synthetic-demo');
  journal.record({ id: 'withdrawn-for-queue-test', scope: scopeForReference(gap), records: [] });
  for (let index = 0; index < 2; index++) await post(`${suggestions}/coverage-gap`, gap);

  const fixture = await seedPartnerEvaluation(app);
  await fixture.submit('queue-record-one', 80);
  await post('/api/consents', { personId: 'synthetic-other-person', partnerId: fixture.partnerId });
  await fixture.submit('queue-other-person', 30, { personId: 'synthetic-other-person' });
  await fixture.submit('queue-record-two', 20);
  await seedQcFollowUps();

  browser = await browserDriver();
  const { send, evaluate, wait, navigate, responsive } = browser;
  const [name, value] = (await app.signIn('tester')).cookie.split('=');
  assert.equal((await send('Network.setCookie', { name, value, url: app.baseUrl, httpOnly: true, sameSite: 'Lax' })).success, true);
  const enter = async (selector) => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    assert.equal(await evaluate(`document.activeElement.matches(${JSON.stringify(selector)})`), true, `Cannot focus ${selector}`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  };
  const button = (label) => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})`;
  await navigate(`${app.baseUrl}/program-policy.html`);
  await wait("document.querySelector('#reference-suggestions-queue details > summary')?.textContent.includes('2 correction suggestions')");
  await enter('#reference-suggestions-queue details > summary');
  await wait("document.querySelectorAll('#reference-suggestions-queue details[open] button:not([hidden])').length === 2");
  await evaluate("document.querySelector('#reference-suggestions-queue details[open] button').click()");
  await wait("!document.querySelector('#reference-suggestions-queue details') && document.activeElement.tagName === 'H3'");
  assert.equal((await get(suggestions)).suggestions.filter(({ referenceId }) => referenceId).length, 1);
  await post(`${suggestions}/coverage-gap`, gap);
  await evaluate(`${button('Mark 2 reports reviewed')}.click()`);
  await wait("document.activeElement.textContent === 'Refresh review queue'");
  await evaluate('document.activeElement.click()');
  await wait(`${button('Mark 3 reports reviewed')} && document.activeElement.tagName === 'H3'`);
  await responsive('Grouped policy review queue');
  await evaluate(`${button('Mark 3 reports reviewed')}.click()`);
  await wait(`!${button('Mark 3 reports reviewed')} && document.activeElement.tagName === 'H3'`);
  await wait(`[...document.querySelectorAll('#my-coverage-gap-reports-content li')]
    .filter(item => item.textContent.includes('Read by a reviewer on') && item.textContent.includes('No reviewed reference covers')).length === 3`);
  assert.equal((await get(suggestions)).suggestions.filter(({ coverageGap }) => coverageGap).length, 0);

  await navigate(`${app.baseUrl}/review.html`);
  await wait("document.querySelectorAll('#queue-list .queue-row').length === 3");
  assert.match(await evaluate("document.querySelector('#queue-summary').textContent"), /oldest first/);
  await evaluate("const layout = document.getElementById('queue-layout'); layout.value = 'person'; layout.dispatchEvent(new Event('change'))");
  await wait("document.querySelectorAll('#queue-list details').length === 2");
  await enter('#queue-list details > summary');
  await wait("document.querySelectorAll('#queue-list details[open] .queue-row').length === 2");
  await enter('#queue-list details[open] .queue-row');
  await wait("document.querySelector('#detail h1').textContent.includes('80 hours')");
  await responsive('Grouped partner evidence queue');
  await evaluate(`${button('Approve')}.click()`);
  await wait("document.querySelector('#detail').textContent.includes('Reviewed by')");
  assert.equal((await get('/api/admin/partner-records?status=pending')).records.length, 2);

  await navigate(`${app.baseUrl}/eligibility-qc-corrections.html`);
  await wait("document.querySelectorAll('#qc-workspace details').length === 2");
  assert.match(await evaluate("document.querySelector('#qc-workspace details[data-queue-group=ready] summary').textContent"), /2 follow-ups/);
  await enter('#qc-workspace details[data-queue-group=ready] summary');
  await wait("document.querySelectorAll('#qc-workspace details[data-queue-group=ready][open] a').length === 2");
  await responsive('Grouped SNAP QC follow-ups');
  await evaluate("document.querySelector('#qc-workspace details[data-queue-group=ready] a').click()");
  await wait("document.querySelector('#qc-workspace h2')?.textContent.startsWith('QC review ')");
  assert.equal((await get(qcPath)).corrections.length, 3);
  assert.deepEqual(browser.exceptions, []);
  console.log('Review queue groups passed in Chromium: policy refresh and individual review, partner evidence, SNAP QC links, keyboard and three widths.');
} finally {
  if (browser) await browser.close();
  await app.close();
  referenceDb.close();
}
