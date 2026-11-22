// Optional two-repository acceptance check. Run with qc_platform's pinned
// Node and tsx; the original fixture boots a separate, isolated qc_platform.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { readQcPlatformRelease } from '../src/eligibility/qcPlatformReleaseAdapter.js';
import { readQcPlatformConnection } from '../src/eligibility/qcPlatformReleaseConnection.js';
import { createQcCorrectionService } from '../src/eligibility/qcCorrectionService.js';
import { startTestServer, TEST_PASSWORD } from '../tests/helpers/startTestServer.js';

const checkout = process.env.QC_PLATFORM_CHECKOUT;
if (!checkout) throw new Error('Set QC_PLATFORM_CHECKOUT to a separate qc_platform checkout.');
process.chdir(resolve(checkout));
const at = (file) => pathToFileURL(resolve(file)).href;
const { apiEnv, BASE_URL, WEB_ROOT } = await import(at('test/support.ts'));
const { clearedSnapPaymentCase, authorizedCents, expectedCents, reviewNo, sampleMonth } =
  await import(at('test/snap_payment_case_fixture.ts'));

test('a released QC review moves through designated case linking and payment verification', async (t) => {
  const qc = await apiEnv((cfg) => { cfg.workflow.returnedReopensAt = 'determination'; });
  t.after(() => qc.app.close());
  const fixture = await clearedSnapPaymentCase(qc);
  const approvedPath = (id) => `/api/transmittals/${id}/eligibility-follow-up`;
  const snapshot = async () => (await qc.db.query('SELECT * FROM case_results WHERE case_id=$1', [fixture.caseId])).rows;
  const before = await snapshot();
  const released = await fixture.release();
  const announced = await fixture.okay(fixture.dir, 'GET', approvedPath(released.id));
  assert.deepEqual(announced.findings, [{ review: reviewNo, caseNumber: 'FIX-9990', month: sampleMonth,
    reference: `${fixture.caseId}.${released.id}`, regionalReturn: false }]);
  assert.equal((await qc.call(fixture.rev, 'GET', approvedPath(released.id))).status, 403);
  const scope = { sourceAgency: qc.cfg.agencyId, sourceCaseId: fixture.caseId, releaseId: released.id, sourceCaseNumber: 'FIX-9990' };
  const source = (options) => readQcPlatformRelease({ ...scope, ...options, query: (sql, params) => qc.db.query(sql, params) });
  for (const refused of [{ sourceAgency: 'wrong-agency' }, { sourceCaseNumber: 'WRONG' }, { releaseId: fixture.caseId }]) {
    await assert.rejects(source(refused), { code: 'qc_frozen_finding_unavailable' });
  }
  const finding = await source();
  assert.deepEqual([finding.round, finding.reviewNo, finding.sampleMonth, finding.authorizedCents, finding.expectedCents],
    [1, reviewNo, sampleMonth, authorizedCents, expectedCents]);
  assert.equal(finding.inputHash, before[0].input_hash);
  assert.equal(finding.ruleSetHash, before[0].rule_set_hash);
  assert.equal(finding.releaseHash, released.hash);
  const browserConnection = process.env.QC_HANDOFF_TEST_SOCKET
    ? await isolatedLibpqService(t, qc, process.env.QC_HANDOFF_TEST_SOCKET)
    : (alias, request) => {
      assert.equal(alias, 'qc-handoff-check');
      return source(request);
    };
  const app = await startTestServer({ multiAgency: true, readQcRelease: browserConnection });
  t.after(() => app.close());
  const member = (name) => app.db.prepare('SELECT id FROM staff_users WHERE username=?').get(name).id;
  const call = async (path, options = {}) => {
    const result = await app.call(path, options);
    assert.ok(result.status === 200 || result.status === 201, result.text);
    return result.json;
  };
  const snap = (await call('/api/program-cases/catalog')).packages.find((pkg) => pkg.programCode === 'SNAP' && pkg.jurisdictionCode === 'US');
  const existing = await call('/api/program-cases', { method: 'POST', body: { packageId: snap.id, policyDate: `${sampleMonth}-01` } });
  const mistaken = await call('/api/program-cases', { method: 'POST', body: { packageId: snap.id, policyDate: `${sampleMonth}-01` } });
  const corrections = createQcCorrectionService({ db: app.db, agencyId: 'synthetic-demo', stateCode: 'MD', enabled: true });
  app.staff.createUser({ username: 'supervisor', displayName: 'Follow-up Supervisor', role: 'admin', password: TEST_PASSWORD }, 'test setup');
  app.staff.createUser({ username: 'release-operator', displayName: 'QC Release Operator', role: 'caseworker', password: TEST_PASSWORD }, 'test setup');
  const supervisor = member('supervisor');
  const operatorId = member('release-operator');
  const workerId = member('worker');
  const worker = (await app.signIn('worker')).cookie;
  const supervisorCookie = (await app.signIn('supervisor')).cookie;
  const operator = (await app.signIn('release-operator')).cookie;
  assert.ok(supervisorCookie && operator);
  const admin = '/api/admin/eligibility-qc-connection';
  const work = '/api/eligibility-qc-releases';
  for (const username of ['supervisor', 'release-operator']) {
    app.db.prepare("INSERT INTO staff_program_assignments VALUES (?,?,'SNAP')").run(correctionsAgency(app), member(username));
  }
  assert.equal((await app.call(admin, { as: worker })).status, 403);
  assert.equal((await app.call(work, { as: operator })).status, 403);
  const access = (staffId, permission, granted = true) => call(`${admin}/access`, { method: 'PUT', body: { staffId, permission, granted } });
  corrections.bindSource({ source: finding.source, sourceAgency: finding.sourceAgency, serviceAlias: 'qc-handoff-check' });
  await access(supervisor, 'supervisor');
  await access(operatorId, 'operator');
  assert.equal((await call('/api/session', { as: operator })).qcReleaseOperator, true);
  assert.equal((await app.call(work)).status, 403);
  const { caseNumber, reference } = announced.findings[0];
  const check = () => call(`${work}/status`, { method: 'POST', body: { reference }, as: operator });
  assert.deepEqual(await check(), { linked: null });
  const body = { reference, sourceCaseNumber: caseNumber, caseReference: existing.reference, supervisorId: supervisor, confirmedMatch: true };
  const link = (updates = {}) => app.call(work, { method: 'POST', as: operator, body: { ...body, ...updates } });
  const { version } = await call(admin);
  const settings = (version, paused) => call(admin, { method: 'PUT', body: { version, paused, label: 'SNAP quality control' } });
  await settings(version, true);
  assert.equal((await link()).json.error, 'qc_linking_unavailable');
  assert.equal((await app.call(admin, { method: 'PUT', body: { version, paused: false, label: 'SNAP quality control' } }))
    .json.error, 'qc_connection_changed');
  if (process.env.QCP_BROWSER_BUILD_DIR) {
    // The receiving screen is resumed by an administrator in the browser.
    await resumeLinkingInBrowser(app, (await app.signIn('tester')).cookie);
  } else {
    await settings(version + 1, false);
  }
  assert.equal((await link({ sourceCaseNumber: 'WRONG' })).json.error, 'qc_frozen_finding_unavailable');
  assert.equal((await link({ caseReference: 'NO-SUCH-SNAP-CASE' })).json.error, 'qc_snap_case_required');
  assert.equal((await link({ confirmedMatch: false })).status, 400);
  let id;
  if (process.env.QCP_BROWSER_BUILD_DIR) {
    id = await linkInBrowser(app, qc, fixture, operator, { ...body, caseReference: mistaken.reference }, existing.reference);
  } else {
    const created = await link({ caseReference: mistaken.reference });
    assert.equal(created.status, 201, created.text);
    id = created.json.linked.id;
    assert.equal((await link()).json.error, 'qc_case_link_conflict');
    const corrected = await link({ relink: { version: created.json.linked.version,
      reason: 'The approved crosswalk identifies a different case.', reviewedLedger: true } });
    assert.equal(corrected.status, 200, corrected.text);
    assert.equal(corrected.json.relinked, true);
    assert.equal(corrected.json.linked.id, id);
  }
  assert.equal((await link()).status, 200);
  assert.equal((await check()).linked.caseReference, existing.reference);
  assert.equal(app.db.prepare('SELECT actor_id FROM qc_eligibility_correction_events WHERE correction_id=? AND version=1').get(id).actor_id, operatorId);
  assert.equal((await app.call(`${admin}/access`, { method: 'PUT', body: { staffId: supervisor, permission: 'supervisor', granted: false } }))
    .json.error, 'qc_supervisor_has_open_work');
  const base = `/api/eligibility-qc-corrections/${id}`;
  const move = (action, body, as) => call(`${base}/${action}`, { method: 'POST', body, as });
  await move('assign', { version: 2, workerId, instructions: 'Check the issued benefits in the October ledger.' }, supervisorCookie);
  await move('accept', { version: 3 }, worker);
  await move('submit-evidence', { version: 4, reference: 'FIX-ISSUANCE-9990', originalIssuedCents: authorizedCents,
    supplementalIssuedCents: expectedCents - authorizedCents, reviewedIssuanceRecord: true }, worker);
  await move('confirm', { version: 5, reviewedIssuanceRecord: true }, supervisorCookie);
  const retained = (await call(`/api/program-cases/${existing.id}`, { as: worker })).qcCorrections[0];
  assert.equal(retained.status, 'confirmed');
  assert.equal(retained.evidence.reference, 'FIX-ISSUANCE-9990');
  assert.equal((await check()).linked.status, 'confirmed');
  const { ELNAME } = await import(at('server/domain/codes.ts'));
  await fixture.okay(fixture.dir, 'POST', `/api/cases/${fixture.caseId}/regional-outcomes`, {
    outcome: 'returned', letterDate: `${sampleMonth}-15`, note: 'Regional Office returned the review for reconciliation.',
    elements: [Number(Object.keys(ELNAME)[0])],
  });
  const returned = await fixture.okay(fixture.dir, 'GET', approvedPath(released.id));
  assert.deepEqual(returned.findings, [{ ...announced.findings[0], regionalReturn: true }]);
  assert.ok((await check()).sourceReview.regionalReturnAt);
  assert.equal((await link()).json.error, 'qc_review_returned');
  assert.equal((await app.call(`${base}/assign`, { method: 'POST', as: supervisorCookie,
    body: { version: 6, workerId, instructions: 'This version should not proceed after a return.' } })).json.error, 'qc_review_returned');
  const held = await call(base, { as: worker });
  assert.ok(held.sourceReview.regionalReturnAt);
  assert.deepEqual(held.evidence, retained.evidence);
  await access(operatorId, 'operator', false);
  assert.equal((await link()).status, 403);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await fixture.okay(fixture.dir, 'GET', `/api/transmittals/${released.id}`), released);
});

function correctionsAgency(app) {
  return app.tenants.find((tenant) => tenant.db === app.db).agencyId;
}

async function isolatedLibpqService(t, qc, socket) {
  const [{ name, unixSocket }] = (await qc.db.query(`SELECT current_database() AS name,
    inet_server_addr() IS NULL AS "unixSocket"`)).rows;
  assert.ok(unixSocket && /^qcp_t_[0-9]+_[0-9]+$/.test(name) && /^\/tmp\/[A-Za-z0-9._-]+$/.test(socket),
    'The libpq exercise requires a new Postgres test database on a private local socket.');
  await qc.db.query('CREATE ROLE qc_handoff_check LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT');
  await qc.db.query(`GRANT SELECT(agency_id,id,review_no,sample_month,transmitted_at,case_number,kind,case_type,disposition)
    ON cases TO qc_handoff_check`);
  await qc.db.query(`GRANT SELECT(agency_id,id,file_hash,case_ids,status,approved_at)
    ON transmittals TO qc_handoff_check`);
  await qc.db.query(`GRANT SELECT(agency_id,case_id,round,frozen_at,item8,allotment_cents,error_amount_cents,input_hash,rule_set_hash,rule_trace)
    ON case_results TO qc_handoff_check`);
  await qc.db.query(`GRANT SELECT(agency_id,case_id,review_round,transmittal_id)
    ON transmittal_review_reservations TO qc_handoff_check`);
  await qc.db.query(`CREATE POLICY qc_handoff_check_reservations ON transmittal_review_reservations
    TO qc_handoff_check USING (agency_id='${qc.cfg.agencyId}')`);
  await qc.db.query(`GRANT SELECT(agency_id,case_id,outcome,at) ON regional_outcomes TO qc_handoff_check`);
  const directory = mkdtempSync(join(tmpdir(), 'qc-handoff-service-'));
  const file = join(directory, 'pg_service.conf');
  writeFileSync(file, `[qc-handoff-check]\nhost=${socket}\ndbname=${name}\nuser=qc_handoff_check\n`, { mode: 0o600 });
  const previous = process.env.PGSERVICEFILE;
  process.env.PGSERVICEFILE = file;
  t.after(() => {
    if (previous === undefined) delete process.env.PGSERVICEFILE;
    else process.env.PGSERVICEFILE = previous;
    rmSync(directory, { recursive: true, force: true });
  });
  return readQcPlatformConnection;
}

async function openBrowser() {
  const { pdfBrowserOptions } = await import(at('server/domain/letters_pdf.ts'));
  const { chromium } = await import(at('node_modules/playwright-core/index.mjs'));
  return chromium.launch(pdfBrowserOptions());
}

async function signedInPage(browser, origin, cookie, errors, transport) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  if (transport) {
    const { attachApplication } = await import(at('test/browser_transport.ts'));
    await attachApplication(context, transport);
  }
  const boundary = cookie.indexOf('=');
  await context.addCookies([{ name: cookie.slice(0, boundary), value: cookie.slice(boundary + 1), url: origin }]);
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  return page;
}

async function resumeLinkingInBrowser(app, admin) {
  const browser = await openBrowser();
  const errors = [];
  try {
    const page = await signedInPage(browser, app.baseUrl, admin, errors);
    await page.goto(`${app.baseUrl}/eligibility-qc-connection.html`);
    await page.getByLabel('Name staff see').fill('Approved SNAP QC source');
    await page.getByRole('checkbox', { name: 'Pause new links' }).uncheck();
    await page.getByRole('button', { name: 'Save connection settings' }).click();
    await page.getByText('Connection settings saved.', { exact: true }).waitFor();
    await page.reload();
    assert.equal(await page.getByLabel('Name staff see').inputValue(), 'Approved SNAP QC source');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

async function linkInBrowser(app, qc, fixture, operator, body, correctReference) {
  cpSync(process.env.QCP_BROWSER_BUILD_DIR, WEB_ROOT, { recursive: true });
  const browser = await openBrowser();
  const errors = [];
  try {
    const director = await signedInPage(browser, BASE_URL, fixture.dir.cookie, errors, qc.app);
    await director.clock.setFixedTime(new Date('2026-11-22T15:00:00Z'));
    await director.goto(`${BASE_URL}/#/transmittal`);
    await director.getByRole('button', { name: 'View file', exact: true }).waitFor();
    await director.getByLabel('Fiscal year').selectOption('2026');
    await director.route('**/api/transmittals', (route) => route.request().method() === 'GET'
      ? route.fulfill({ status: 503, json: { message: 'The list is temporarily unavailable.' } })
      : route.fallback(), { times: 2 });
    await director.getByRole('button', { name: 'Make an upload file from cleared cases' }).click();
    await director.getByText('The upload list could not be refreshed.', { exact: false }).waitFor();
    await director.getByRole('button', { name: 'Retry loading the list' }).click();
    await director.getByText('This file already includes reviews from your selection.').waitFor();
    await director.getByRole('button', { name: 'Eligibility follow-up', exact: true }).click();
    const panel = director.getByRole('dialog', { name: 'Eligibility follow-up' });
    const reference = await panel.getByText(body.reference, { exact: true }).textContent();
    await panel.getByText(`QC case ${body.sourceCaseNumber}`, { exact: false }).waitFor();

    const staff = await signedInPage(browser, app.baseUrl, operator, errors);
    await staff.goto(`${app.baseUrl}/eligibility-qc-releases.html`);
    await staff.getByLabel('QC follow-up reference', { exact: true }).fill(reference);
    await staff.getByRole('button', { name: 'Check follow-up status' }).click();
    await staff.getByText('Not linked to an eligibility case yet.').waitFor();
    await staff.getByLabel('Case number in the QC system').fill(body.sourceCaseNumber);
    await staff.getByLabel('Existing SNAP case reference in this system').fill(body.caseReference);
    await staff.getByLabel('Supervisor for the follow-up').selectOption(String(body.supervisorId));
    await staff.getByRole('checkbox', { name: /confirmed both records/ }).check();
    const pending = staff.waitForResponse((res) => res.request().method() === 'POST' && new URL(res.url()).pathname === '/api/eligibility-qc-releases');
    await staff.getByRole('button', { name: 'Link this finding' }).click();
    const response = await pending;
    assert.equal(response.status(), 201, await response.text());
    await staff.getByText('Finding linked.', { exact: false }).waitFor();
    await staff.getByRole('button', { name: 'Correct this case link' }).focus();
    await staff.keyboard.press('Enter');
    await staff.getByLabel('Existing SNAP case reference in this system').fill(correctReference);
    await staff.getByLabel('Reason for changing the link').fill('The approved crosswalk identifies a different case.');
    await staff.getByRole('checkbox', { name: /reconciled any prior payment/ }).check();
    await staff.getByRole('checkbox', { name: /confirmed both records/ }).check();
    await staff.getByRole('button', { name: 'Save corrected case link' }).click();
    await staff.getByText('Case link corrected.', { exact: false }).waitFor();
    for (const width of [390, 768, 1280]) {
      await staff.setViewportSize({ width, height: 844 });
      assert.ok(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.deepEqual(errors, []);
    return (await response.json()).linked.id;
  } finally {
    await browser.close();
  }
}
