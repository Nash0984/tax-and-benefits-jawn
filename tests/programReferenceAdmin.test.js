import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { createProgramReferenceReleaseJournal, scopeForReference } from '../src/rules/programReferenceReleaseJournal.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';
import { startTestServer } from './helpers/startTestServer.js';
import { reviewedProgramReferences } from './helpers/reviewedProgramReferences.js';

const referencesPath = '/api/program-references';
const previewPath = '/api/admin/program-reference-coverage/preview';
const suggestionsPath = '/api/program-reference-suggestions';
const myGapsPath = `${suggestionsPath}/coverage-gap/mine`;

test('program policy staff see exact agency references and administrators can preview date loss without publishing', async (t) => {
  const referenceStore = createProgramReferenceStore({ candidates: [], references: reviewedProgramReferences() });
  const app = await startTestServer({ multiAgency: true, programReferenceStore: referenceStore });
  t.after(() => app.close());
  const current = await app.call(referencesPath);
  assert.equal(current.status, 200, current.text);
  const md = current.json.references.find(({ id }) => id === 'liheap-md-fy27-v1');
  assert.ok(md);
  assert.equal(md.values, undefined);
  assert.equal(current.json.references.some(({ jurisdiction }) => ['IL', 'AK', 'HI', 'PA', 'PHL'].includes(jurisdiction)), false);
  const payload = { referenceId: md.id, contentHash: md.contentHash, from: '2026-07-02', through: md.through };
  const preview = (body, options) => app.call(previewPath, { method: 'POST', body, ...options });
  for (const [from, kind, date] of [['2026-07-02', 'gap', '2026-07-01'], ['2026-06-30', 'overlap', '2026-06-30']]) {
    const response = await preview({ ...payload, from });
    assert.equal(response.status, 200, response.text);
    assert.equal(response.json.ok, false);
    assert.deepEqual(response.json.findings.map(({ kind, from, through }) => [kind, from, through]), [[kind, date, date]]);
  }
  assert.equal((await preview({ ...payload, contentHash: '0'.repeat(64) })).status, 409);
  assert.equal((await preview({ ...payload, from: '2026-02-30' })).status, 400);
  assert.equal((await preview(payload, { as: (await app.signIn('worker')).cookie })).status, 403);
  assert.equal((await app.call(referencesPath, { anonymous: true })).status, 401);
  assert.deepEqual((await app.call(referencesPath)).json, current.json, 'preview does not change the executable reference');
});

test('caseworkers can report a rule concern, and only their agency administrator can mark it reviewed', async (t) => {
  const app = await startTestServer({ multiAgency: true, programReferenceStore: createProgramReferenceStore({
    candidates: [], references: reviewedProgramReferences(),
  }) });
  t.after(() => app.close());
  const worker = (await app.signIn('worker')).cookie;
  assert.ok(worker);
  const references = (await app.call(referencesPath, { as: worker })).json.references;
  const shared = references.find(({ program }) => program === 'TAX_CTC');
  const body = { referenceId: shared.id, contentHash: shared.contentHash, sourceCitation: 'Synthetic policy authority, section 3',
    suggestion: 'Check this synthetic source against the applicable tax year.' };
  const send = (payload, options) => app.call(suggestionsPath, { method: 'POST', body: payload, as: worker, ...options });
  assert.equal((await send({ ...body, suggestion: 'too short' })).status, 400);
  assert.equal((await send({ ...body, referenceId: 'liheap-il-fy27-v1' })).status, 409);
  assert.equal((await send(body, { as: null })).status, 401);
  const submitted = await send(body);
  assert.equal(submitted.status, 201, submitted.text);
  const { id } = submitted.json;
  assert.equal((await app.call(suggestionsPath, { as: worker })).status, 403);
  assert.deepEqual((await app.call(myGapsPath, { as: worker })).json, { reports: [] },
    'correction suggestions are not coverage gap reports');
  const queue = await app.call(suggestionsPath);
  assert.equal(queue.status, 200, queue.text);
  assert.deepEqual(queue.json.suggestions.map(({ id: suggestionId }) => suggestionId), [id]);
  const review = (options) => app.call(`${suggestionsPath}/${id}/review`, { method: 'POST', body: {}, ...options });
  assert.equal((await review({ as: worker })).status, 403);
  const host = 'pennsylvania-demo.localhost';
  const other = (await app.signIn('tester', undefined, host)).cookie;
  assert.ok(other);
  assert.deepEqual((await app.call(suggestionsPath, { as: other, headers: { host } })).json.suggestions, []);
  assert.equal((await review({ as: other, headers: { host } })).status, 409);
  assert.equal((await review()).status, 200);
  assert.equal((await review()).status, 409);
  assert.deepEqual((await app.call(suggestionsPath)).json.suggestions, []);
  assert.deepEqual((await app.call(referencesPath)).json.references, references, 'reviewing a suggestion never changes a reference');
  assert.equal(verifyAuditLog(app.db).ok, true);
  const events = app.db.prepare("SELECT event, details_json FROM audit_log WHERE event LIKE 'program.reference_correction_%' ORDER BY seq").all();
  assert.deepEqual(events.map(({ event }) => event), ['program.reference_correction_suggested', 'program.reference_correction_reviewed']);
  assert.ok(events.every(({ details_json }) => !details_json.includes(body.suggestion)));
});

test('staff report a fully withdrawn scope without case data or a publication, under the existing agency review permissions', async (t) => {
  const platform = await createPostgresPlatformFixture();
  const store = createProgramReferenceStore({ candidates: [], references: reviewedProgramReferences() });
  const app = await startTestServer({ multiAgency: true, programReferenceStore: store, platformReferenceDb: platform.pool });
  t.after(async () => { await app.close(); await platform.close(); });
  const workerLogin = await app.signIn('worker');
  const worker = { as: workerLogin.cookie };
  const paHost = 'pennsylvania-demo.localhost';
  const pa = { as: (await app.signIn('tester', undefined, paHost)).cookie, headers: { host: paHost } };
  const paWorkerLogin = await app.signIn('worker', undefined, paHost);
  const paWorker = { as: paWorkerLogin.cookie, headers: { host: paHost } };
  assert.ok(worker.as && pa.as && paWorker.as);
  assert.equal(workerLogin.json.user.id, paWorkerLogin.json.user.id, 'local staff IDs can repeat in different agency stores');
  const post = (path, body, options) => app.call(path, { method: 'POST', body, ...options });
  const report = (body, options = worker) => post(`${suggestionsPath}/coverage-gap`, body, options);
  const mine = async (options = worker, path = myGapsPath) => {
    const response = await app.call(path, options);
    assert.equal(response.status, 200, response.text);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json;
  };
  const policyDate = '2026-11-21';
  const missing = { program: 'LIFELINE', key: 'income-authority', layer: 'federal', jurisdiction: 'US', basis: 'federal-poverty-percent' };
  const gap = { ...missing, policyDate };
  const localJournal = createProgramReferenceReleaseJournal(app.db, 'synthetic-demo');
  const localScope = scopeForReference(missing);
  const initialRows = store.reviewedReferences().filter((row) => scopeForReference(row) === localScope);
  assert.ok(initialRows.length);
  const { id: packageId } = loadPortfolioCatalog().list().find(({ usesVerifiedReferences, title }) =>
    usesVerifiedReferences && title === 'Lifeline income check');
  const created = await post('/api/program-cases', { packageId, policyDate }, worker);
  assert.equal(created.status, 201, created.text);
  const casePath = `/api/program-cases/${created.json.id}`;
  assert.equal((await report(gap)).json.error, 'reference_coverage_gap_unavailable');
  assert.equal((await report({ ...gap, policyDate: '2026-01-01' })).json.error, 'reference_coverage_gap_unavailable',
    'an uncovered date alone is not a fully missing scope');

  localJournal.record({ id: 'withdrawn-for-test', scope: localScope, records: [] });
  const detail = await app.call(casePath, worker);
  assert.equal(detail.status, 200, detail.text);
  const [{ status, ...diagnosed }] = detail.json.policyComparison.referenceCoverage.issues;
  assert.equal(status, 'missing_reference');
  assert.deepEqual(diagnosed, gap);
  assert.deepEqual((await app.call(referencesPath, worker)).json.missingScopes, [missing]);
  assert.deepEqual((await app.call(referencesPath, pa)).json.missingScopes, []);
  assert.equal((await report(gap, { anonymous: true })).status, 401);
  assert.equal((await report(gap, pa)).json.error, 'reference_coverage_gap_unavailable',
    'the same shared scope is still reviewed for the other agency');
  assert.equal((await report({ ...gap, program: 'LIHEAP', key: 'household-limits', layer: 'state',
    jurisdiction: 'MD', basis: 'monthly-gross-cents' }, pa)).json.error, 'reference_coverage_scope_unavailable');
  for (const extra of [{ caseId: created.json.id }, { household: {} }, { referenceId: initialRows[0].id },
    { contentHash: '0'.repeat(64) }, { agencyId: 'synthetic-alt' }, { destination: 'platform' }, { suggestion: 'Unexpected text' }]) {
    assert.equal((await report({ ...gap, ...extra })).status, 400);
  }
  assert.equal((await report({ ...gap, policyDate: '2026-02-30' })).status, 400);
  assert.equal((await report({ ...gap, basis: 'nonexistent-basis' })).status, 409);
  assert.deepEqual((await app.call(suggestionsPath)).json.suggestions, []);
  assert.equal((await app.call(myGapsPath, { anonymous: true })).status, 401);
  assert.deepEqual(await mine(), { reports: [] });
  const submitted = await report(diagnosed);
  assert.equal(submitted.status, 201, submitted.text);
  const { id, submittedAt } = submitted.json;
  const pending = { id, submittedAt, reviewedAt: null, coverageGap: gap, coverageStatus: 'uncovered' };
  assert.deepEqual(await mine(), { reports: [pending] });
  assert.deepEqual(await mine({}, `${myGapsPath}?staffId=${workerLogin.json.user.id}&agencyId=synthetic-demo`), { reports: [] },
    'even an administrator can only see their own reports here, regardless of query parameters');
  assert.deepEqual(await mine(paWorker, `${myGapsPath}?agencyId=synthetic-demo&id=${id}`), { reports: [] });
  const review = (options, reportCount, reportId = id) => post(`${suggestionsPath}/${reportId}/review`,
    reportCount === undefined ? {} : { reportCount }, options);
  assert.equal((await app.call(suggestionsPath, worker)).status, 403);
  assert.equal((await review(worker)).status, 403);
  assert.deepEqual((await app.call(suggestionsPath, pa)).json.suggestions, []);
  assert.equal((await review(pa)).status, 409);
  assert.deepEqual((await app.call(suggestionsPath)).json.suggestions, [{ id, submittedAt, reportCount: 1, coverageGap: gap }]);
  const second = await post(`${suggestionsPath}/coverage-gap`, gap);
  assert.equal(second.status, 201, second.text);
  assert.notEqual(second.json.id, id);
  const otherDate = { ...gap, policyDate: '2026-11-22' };
  const otherDateReport = await report(otherDate);
  assert.equal(otherDateReport.status, 201, otherDateReport.text);
  const paDb = app.agencyDbs.get('synthetic-alt');
  createProgramReferenceReleaseJournal(paDb, 'synthetic-alt').record({ id: 'withdrawn-for-pa-test', scope: localScope, records: [] });
  const paReport = await report(gap, pa);
  assert.equal(paReport.status, 201, paReport.text);
  const grouped = (await app.call(suggestionsPath)).json.suggestions;
  assert.equal(grouped.length, 2);
  const group = grouped.find(({ coverageGap }) => coverageGap.policyDate === policyDate);
  assert.ok([id, second.json.id].includes(group.id));
  assert.deepEqual(group, { id: group.id, submittedAt, reportCount: 2, coverageGap: gap });
  assert.deepEqual(grouped.find(({ id }) => id === otherDateReport.json.id),
    { ...otherDateReport.json, reportCount: 1, coverageGap: otherDate });
  assert.deepEqual((await app.call(suggestionsPath, pa)).json.suggestions, [{ ...paReport.json, reportCount: 1, coverageGap: gap }]);
  for (const count of [undefined, 1, 3]) {
    assert.equal((await review(undefined, count, group.id)).json.error, 'reference_coverage_gap_group_changed');
  }
  for (const invalid of [null, '2', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await review(undefined, invalid, group.id)).status, 400);
  }
  assert.equal((await post(`${suggestionsPath}/${group.id}/review`, { reportCount: 2, caseId: created.json.id })).status, 400);
  assert.deepEqual((await app.call(suggestionsPath)).json.suggestions, grouped);
  assert.equal(Number((await platform.pool.query('SELECT count(*) AS count FROM program_reference_coverage_gap_reports')).rows[0].count), 0);
  assert.equal(app.db.prepare('SELECT count(*) AS count FROM program_reference_suggestions').get().count, 0,
    'a gap does not insert a surrogate correction');

  const publishers = '/api/program-reference-publication/publishers';
  const grant = await post(publishers, { username: 'worker' });
  assert.equal(grant.status, 201, grant.text);
  assert.deepEqual((await app.call(suggestionsPath, worker)).json.suggestions, grouped);
  assert.equal((await post(`${publishers}/${grant.json.id}/revoke`, {})).status, 200);
  assert.equal((await review(worker, 2, group.id)).status, 403);
  assert.equal((await review(pa, 2, group.id)).status, 409);
  const acknowledgment = await review(undefined, 2, group.id);
  assert.equal(acknowledgment.status, 200, acknowledgment.text);
  assert.equal(acknowledgment.json.reportCount, 2);
  const reviewedAt = acknowledgment.json.reviewedAt;
  assert.ok(reviewedAt);
  const personalReport = (report, coverageGap, reviewedAt, coverageStatus = 'uncovered') =>
    ({ ...report, coverageGap, reviewedAt, coverageStatus });
  const acknowledged = { ...pending, reviewedAt };
  assert.deepEqual((await mine()).reports.find((row) => row.id === id), acknowledged);
  assert.deepEqual(await mine({}), { reports: [personalReport(second.json, gap, reviewedAt)] });
  assert.deepEqual(await mine(pa), { reports: [personalReport(paReport.json, gap, null)] });
  assert.equal((await review(undefined, 2, group.id)).status, 409);
  assert.deepEqual((await app.call(suggestionsPath)).json.suggestions, grouped.filter(({ id }) => id !== group.id));
  assert.deepEqual((await app.call(suggestionsPath, pa)).json.suggestions, [{ ...paReport.json, reportCount: 1, coverageGap: gap }]);
  const later = await report(gap);
  assert.equal(later.status, 201, later.text);
  assert.deepEqual((await app.call(suggestionsPath)).json.suggestions.find(({ coverageGap }) => coverageGap.policyDate === policyDate),
    { ...later.json, reportCount: 1, coverageGap: gap });
  assert.equal((await review(undefined, 2, group.id)).status, 409, 'an old group cannot acknowledge a later report');
  assert.equal((await review(undefined, undefined, later.json.id)).status, 200, 'existing single-report requests remain supported');
  assert.equal((await review(undefined, 1, otherDateReport.json.id)).status, 200);
  assert.deepEqual((await app.call(suggestionsPath)).json.suggestions, []);
  const workerReports = [acknowledged, personalReport(later.json, gap, reviewedAt),
    personalReport(otherDateReport.json, otherDate, reviewedAt)].sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(await mine(), { reports: workerReports }, 'each report survives review without implying any coverage change');
  assert.deepEqual((await app.call(casePath, worker)).json, detail.json);
  assert.equal(app.db.prepare('SELECT count(*) AS count FROM program_reference_releases').get().count, 1);
  assert.equal(Number((await platform.pool.query('SELECT count(*) AS count FROM program_reference_releases')).rows[0].count), 0);
  const events = app.db.prepare("SELECT event, actor, case_id, details_json FROM audit_log WHERE event LIKE 'program.reference_coverage_gap_%' ORDER BY seq").all();
  assert.ok(events.every(({ case_id }) => case_id === null));
  assert.notEqual(events[0].actor, events[1].actor, 'each staff member remains separately attributable');
  assert.deepEqual(events.map(({ event, details_json }) => [event, JSON.parse(details_json)]), [
    ['program.reference_coverage_gap_reported', { suggestionId: id, coverageGap: gap }],
    ['program.reference_coverage_gap_reported', { suggestionId: second.json.id, coverageGap: gap }],
    ['program.reference_coverage_gap_reported', { suggestionId: otherDateReport.json.id, coverageGap: otherDate }],
    ...[id, second.json.id].sort().map((suggestionId) => ['program.reference_coverage_gap_reviewed', { suggestionId }]),
    ['program.reference_coverage_gap_reported', { suggestionId: later.json.id, coverageGap: gap }],
    ['program.reference_coverage_gap_reviewed', { suggestionId: later.json.id }],
    ['program.reference_coverage_gap_reviewed', { suggestionId: otherDateReport.json.id }],
  ]);
  assert.equal(verifyAuditLog(app.db).ok, true);

  const adminReport = await report(gap, {});
  assert.equal(adminReport.status, 201, adminReport.text);
  assert.deepEqual(await mine(), { reports: workerReports }, 'a second submitter in the same agency has a separate history');
  localJournal.record({ id: 'later-period-for-test', scope: localScope, records: [
    { ...initialRows[0], id: 'later-row-for-test', from: '2026-11-22', through: '2027-01-01' },
  ] });
  assert.deepEqual(await mine(), { reports: workerReports.map((row) => ({
    ...row, coverageStatus: row.coverageGap.policyDate === policyDate ? 'uncovered' : 'covered',
  })) }, 'publication for a different date does not restore coverage');

  const matchingRow = { ...initialRows[0], id: 'matching-row-for-test', from: policyDate, through: policyDate };
  localJournal.record({ id: 'ambiguous-for-test', scope: localScope, records: [
    matchingRow, { ...matchingRow, id: 'overlapping-row-for-test' },
  ] });
  assert.deepEqual(await mine(), { reports: workerReports.map((row) => ({
    ...row, coverageStatus: row.coverageGap.policyDate === policyDate ? 'unverified' : 'uncovered',
  })) },
    'an ambiguous schedule is not restored coverage, and acknowledgment is still visible');

  localJournal.record({ id: 'restored-for-test', scope: localScope, records: initialRows });
  assert.equal((await report(gap)).json.error, 'reference_coverage_gap_unavailable', 'a stale form cannot report a restored scope');
  assert.deepEqual(await mine(), { reports: workerReports.map((row) => ({ ...row, coverageStatus: 'covered' })) });
  const adminRows = [personalReport(second.json, gap, reviewedAt, 'covered'), personalReport(adminReport.json, gap, null, 'covered')]
    .sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(await mine({}), { reports: adminRows }, 'coverage can be restored before a different report is acknowledged');
});
