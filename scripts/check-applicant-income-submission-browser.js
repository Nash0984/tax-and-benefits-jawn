import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestServer } from '../tests/helpers/startTestServer.js';
import { browserDriver } from './browser/driver.js';

const applicationNumber = '4826';
const app = await startTestServer({ signedIn: false });
const staff = await app.signIn('tester');
const caseId = app.caseIdFor(applicationNumber);
const issued = await app.call(`/api/cases/${caseId}/applicant-access`, {
  method: 'POST',
  body: {},
  as: staff.cookie,
});
assert.equal(issued.status, 201);

const temporary = await mkdtemp(join(tmpdir(), 'applicant-income-browser-'));
const pdfPath = join(temporary, 'fictional-pay-document.pdf');
await writeFile(pdfPath, '%PDF-1.4\nFictional browser-check pay record.\n%%EOF');
let browser;

try {
  browser = await browserDriver();
  const { send, navigate, evaluate, wait, responsive } = browser;

  await navigate(`${app.baseUrl}/apply.html?application=${applicationNumber}`);
  await wait("document.querySelector('#applicant-code')");
  assert.equal(
    await evaluate(`(async () => (await fetch('/api/applications/${applicationNumber}')).status)()`),
    401,
    'Anonymous visitors cannot read an application',
  );
  await evaluate(`(() => {
    document.querySelector('#applicant-code').value = ${JSON.stringify(issued.json.code)};
    document.querySelector('#app form').requestSubmit();
  })()`);
  await wait("document.querySelector('input[name=\"how\"][value=\"docs\"]')");
  await responsive('Applicant sign-in and income source choice');

  await evaluate(`(() => {
    document.querySelector('input[name="how"][value="docs"]').click();
    document.querySelector('#income-consent').click();
    document.querySelector('#app form').requestSubmit();
  })()`);
  await wait("document.querySelector('#pay-stub-files')");
  assert.match(await evaluate("document.querySelector('#app').textContent"), /Use a fictional pay document only/);

  const documentTree = await send('DOM.getDocument');
  const fileInput = await send('DOM.querySelector', {
    nodeId: documentTree.root.nodeId,
    selector: '#pay-stub-files',
  });
  assert.ok(fileInput.nodeId, 'Applicant upload control is present');
  await send('DOM.setFileInputFiles', { nodeId: fileInput.nodeId, files: [pdfPath] });
  await wait("document.querySelector('.file-list li .ok')?.textContent === 'Added'");
  await responsive('Applicant document upload');

  await evaluate("document.querySelector('#app form').requestSubmit()");
  await wait("document.querySelector('#app h1')?.textContent === 'Review the information before sending'");
  await responsive('Applicant submission review');
  await evaluate("document.querySelector('#app form').requestSubmit()");
  await wait("document.querySelector('#app h1')?.textContent === 'Your pay information was saved for staff review'");

  const savedApplication = await evaluate(
    `(async () => (await fetch('/api/applications/${applicationNumber}')).json())()`,
  );
  assert.equal(savedApplication.awaitingIncome, false);
  assert.match(
    await evaluate("document.querySelector('#app').textContent"),
    /Your information is saved here with this SNAP application for staff review/,
  );

  await send('Page.reload');
  await wait("document.querySelector('#app h1')?.textContent === 'Your pay information was saved for staff review'");
  await evaluate("document.querySelector('#applicant-sign-out').click()");
  await wait("document.querySelector('#applicant-code')");
  assert.equal(
    await evaluate(`(async () => (await fetch('/api/applications/${applicationNumber}')).status)()`),
    401,
    'Signing out removes application access',
  );

  const secondCase = app.caseIdFor('4821');
  const replacement = await app.call(`/api/cases/${secondCase}/applicant-access`, {
    method: 'POST',
    body: {},
    as: staff.cookie,
  });
  assert.equal(replacement.status, 201);
  assert.equal(
    (await app.call(`/api/cases/${secondCase}/applicant-access/revoke`, {
      method: 'POST',
      body: {},
      as: staff.cookie,
    })).status,
    200,
  );
  assert.equal((await app.call('/api/applicant/signin', {
    method: 'POST',
    body: { applicationNumber: '4821', code: replacement.json.code },
    anonymous: true,
  })).status, 401, 'A revoked access code cannot start a session');

  assert.deepEqual(browser.exceptions, []);
  assert.deepEqual(
    [...browser.networkErrors].sort(),
    [
      '401 /api/applications/4826',
      '401 /api/applications/4826',
    ].sort(),
    'Only expected unauthenticated requests return an error',
  );
  console.log('PASS: applicant code sign-in, consent, PDF upload, staff-review submission, reload, sign-out, and revoked-code refusal.');
} finally {
  if (browser) await browser.close();
  await app.close();
  await rm(temporary, { recursive: true, force: true });
}
