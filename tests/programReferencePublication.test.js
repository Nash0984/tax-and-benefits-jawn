import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { createProgramReferenceReleaseJournal, scopeForReference, withProgramReferenceReleases } from '../src/rules/programReferenceReleaseJournal.js';
import { createPostgresProgramReferenceReleaseJournal } from '../src/rules/postgresProgramReferenceReleaseJournal.js';
import { verifyPostgresAuditLog } from '../src/audit/postgresAuditLog.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';
import { reviewedProgramReferences } from './helpers/reviewedProgramReferences.js';

const agency = '/api/program-reference-publication';
const platform = '/api/platform/reviewed-references';
const active = '/api/program-references';
const date = '2026-11-21';
const replacement = (row, changes = {}) => ({
  referenceId: row.id, contentHash: row.contentHash, mode: 'replace',
  from: row.from, through: row.through, values: [...row.values],
  authority: 'Synthetic test authority', citation: 'Synthetic dated income table',
  url: 'https://example.invalid/synthetic-table', reason: 'Synthetic review of the dates and published income table.', ...changes,
});
const bodyFor = (draft, report, changes) => ({ ...draft, previewHash: report.previewHash, confirmSource: true,
  confirmGaps: false, ...changes });

test('agency publication requires an exact preview and approval for deliberate gaps, and changes only its own case selection', async (t) => {
  const store = createProgramReferenceStore({ candidates: [], references: reviewedProgramReferences() });
  const app = await startTestServer({ multiAgency: true, programReferenceStore: store });
  t.after(() => app.close());
  const post = (path, body, options) => app.call(path, { method: 'POST', body, ...options });
  const worker = (await app.signIn('worker')).cookie;
  assert.equal((await app.call(agency, { as: worker })).status, 403);
  const grant = await post(`${agency}/publishers`, { username: 'worker' });
  assert.equal(grant.status, 201, grant.text);
  assert.equal((await app.call(active, { as: worker })).json.canPublish, true);
  assert.equal((await app.call('/api/admin/staff', { as: worker })).status, 403, 'policy permission is not an administrator role');
  const eligible = await app.call(agency, { as: worker });
  assert.equal(eligible.status, 200, eligible.text);
  assert.ok(eligible.json.references.every(({ layer, jurisdiction }) => layer === 'state' && jurisdiction === 'MD'));
  const template = eligible.json.references.find(({ id }) => id === 'liheap-md-fy27-v1');
  const drafts = (body, options = { as: worker }) => post(`${agency}/preview`, body, options);
  const publish = (body, options = { as: worker }) => post(`${agency}/publish`, body, options);
  const overlap = replacement(template, { from: '2026-06-30' });
  const overlapPreview = await drafts(overlap);
  assert.equal(overlapPreview.status, 200, overlapPreview.text);
  assert.equal(overlapPreview.json.findings[0].kind, 'overlap');
  assert.equal((await publish(bodyFor(overlap, overlapPreview.json, { confirmGaps: true }))).json.error, 'reference_release_overlap');
  const gap = replacement(template, { from: '2026-07-02', values: template.values.map((value) => value - 100) });
  const gapPreview = await drafts(gap);
  assert.equal(gapPreview.status, 200, gapPreview.text);
  assert.deepEqual(gapPreview.json.findings.map(({ kind, from, through }) => [kind, from, through]),
    [['gap', '2026-07-01', '2026-07-01']]);
  assert.equal((await publish(bodyFor(gap, gapPreview.json))).json.error, 'reference_release_gap');
  assert.equal((await publish(bodyFor(gap, gapPreview.json, { through: '2027-06-29' }))).json.error, 'reference_preview_required');
  assert.equal((await publish(bodyFor(gap, gapPreview.json, { confirmSource: false }))).json.error, 'reference_preview_required');
  const shared = (await app.call(active)).json.references.find(({ program }) => program === 'TAX_CTC');
  assert.equal((await drafts({ ...gap, referenceId: shared.id, contentHash: shared.contentHash })).status, 409);
  const pa = 'pennsylvania-demo.localhost';
  const paAdmin = await app.signIn('tester', undefined, pa);
  assert.equal((await drafts(gap, { as: paAdmin.cookie, headers: { host: pa } })).status, 409);
  const { id: packageId } = loadPortfolioCatalog().list().find(({ usesVerifiedReferences, jurisdictionCode, programCode }) =>
    usesVerifiedReferences && jurisdictionCode === 'md' && programCode === 'LIHEAP');
  const open = (policyDate = date) => post('/api/program-cases', { packageId, policyDate });
  const before = await open('2026-07-01');
  assert.equal(before.status, 201, before.text);
  assert.ok(before.json.policyBinding.snapshot.references.some(({ id }) => id === template.id));
  const published = await publish(bodyFor(gap, gapPreview.json, { confirmGaps: true }));
  assert.equal(published.status, 201, published.text);
  assert.equal(published.json.boundedDates[0].disposition, 'deliberately_bounded');
  const after = await open();
  assert.equal(after.status, 201, after.text);
  assert.ok(after.json.policyBinding.snapshot.references.some(({ id }) => id === published.json.referenceId));
  const casePath = `/api/program-cases/${before.json.id}`;
  const previousCase = await app.call(casePath);
  assert.equal(previousCase.status, 200, previousCase.text);
  assert.equal(previousCase.json.version, before.json.version);
  assert.deepEqual(previousCase.json.policyBinding.snapshot, before.json.policyBinding.snapshot);
  assert.equal(previousCase.json.policyBinding.available, null);
  const issues = [{ status: 'outside_period', program: 'LIHEAP', key: 'household-limits', layer: 'state',
    jurisdiction: 'MD', basis: 'monthly-gross-cents', policyDate: '2026-07-01' }];
  assert.deepEqual(previousCase.json.policyComparison.referenceCoverage, { issues, canPublishAgencyReferences: true });
  assert.deepEqual((await app.call(casePath, { as: worker })).json.policyComparison.referenceCoverage,
    { issues, canPublishAgencyReferences: true }, 'delegated agency publishers have the same reference destination');
  assert.equal((await open('2026-07-01')).json.policyBinding.referenceStatus, 'outside_period', 'excluded dates do not fall back to shared rows');
  assert.equal(store.resolve(template.program, templateSelector(template), '2026-07-01').reference.id, template.id);
  assert.equal((await app.call(active, { as: paAdmin.cookie, headers: { host: pa } })).json.references
    .some(({ id }) => id === published.json.referenceId), false);
  const saved = app.db.prepare('SELECT payload FROM program_reference_releases').get();
  const savedRelease = JSON.parse(saved.payload);
  assert.equal(savedRelease.reason, gap.reason);
  const savedReference = savedRelease.records.find(({ id }) => id === published.json.referenceId);
  assert.ok(savedReference.reviewEvidence.verifiedAt);
  assert.match(savedReference.reviewEvidence.verifiedBy, /^staff:/);
  assert.equal(savedReference.reviewEvidence.verifiedAt, savedRelease.at.slice(0, 10));
  const publishedReference = (await app.call(active)).json.references
    .find(({ id }) => id === published.json.referenceId);
  assert.equal(publishedReference.currentness.status, 'current');
  assert.equal(publishedReference.currentness.verifiedBy, undefined);
  assert.equal(publishedReference.reviewEvidence, undefined, 'ordinary staff do not receive the reviewer identity');
  assert.equal(verifyAuditLog(app.db).ok, true);
  assert.equal((await post(`${agency}/publishers/${grant.json.id}/revoke`, {})).status, 200);
  assert.equal((await publish(bodyFor(gap, gapPreview.json, { confirmGaps: true }))).status, 403);
  assert.deepEqual((await app.call(casePath, { as: worker })).json.policyComparison.referenceCoverage,
    { issues, canPublishAgencyReferences: false }, 'ordinary staff or a revoked publisher cannot open agency publishing');
  assert.equal((await app.call(casePath, { as: paAdmin.cookie, headers: { host: pa } })).status, 404);
});

const templateSelector = ({ key, layer, jurisdiction, basis }) => ({ key, layer, jurisdiction, basis });

test('a selector release survives reopening the store, leaves another agency unchanged and rejects damaged evidence', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'program-reference-release-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const path = join(dir, 'agency.sqlite');
  const otherDb = openDatabase(':memory:');
  t.after(() => otherDb.close());
  const shared = createProgramReferenceStore({ candidates: [], references: reviewedProgramReferences() });
  const previous = shared.reviewedReferences().find(({ id }) => id === 'liheap-md-fy27-v1');
  const scope = scopeForReference(previous);
  const records = shared.reviewedReferences().filter((row) => scopeForReference(row) === scope)
    .map((row) => row.id === previous.id ? { ...row, id: 'synthetic-reviewed-version', values: row.values.map((v) => v - 50) } : row);
  const writeDb = openDatabase(path);
  try { createProgramReferenceReleaseJournal(writeDb, 'first-agency').record({ id: 'synthetic-release', scope, records }); }
  finally { writeDb.close(); }
  const reopened = openDatabase(path);
  t.after(() => reopened.close());
  const resolve = (store) => store.resolve(previous.program, templateSelector(previous), date);
  const local = withProgramReferenceReleases(shared, createProgramReferenceReleaseJournal(reopened, 'first-agency'));
  const other = withProgramReferenceReleases(shared, createProgramReferenceReleaseJournal(otherDb, 'second-agency'));
  assert.equal(resolve(local).reference.id, 'synthetic-reviewed-version');
  assert.equal(resolve(other).reference.id, previous.id);
  reopened.prepare('UPDATE program_reference_releases SET content_hash=?').run('invalid');
  assert.equal(resolve(local).status, 'invalid_reference', 'invalid agency content cannot fall back to shared data');
  assert.equal(resolve(other).reference.id, previous.id);
});

test('shared publication requires a verified platform grant; local admins and platform reviewers do not gain other powers', async (t) => {
  const control = await createPostgresPlatformFixture();
  t.after(control.close);
  const owner = control.platform;
  const ownerIdentity = 'user_ReferenceTestOwner';
  const reviewerIdentity = 'user_ReferenceTestReviewer';
  const ownerSetup = await owner.issueSetup();
  await owner.claim({ code: ownerSetup.code }, ownerIdentity);
  const store = createProgramReferenceStore({ candidates: [], references: reviewedProgramReferences() });
  const platformReferenceJournal = await createPostgresProgramReferenceReleaseJournal(control.pool, {
    baseReferences: store.reviewedReferences(),
  });
  const email = 'reference-reviewer@example.invalid';
  const app = await startTestServer({ signedIn: false, multiAgency: true, staffAuthMode: 'clerk', platformOwner: owner,
    programReferenceStore: store, platformReferenceDb: control.pool, platformReferenceJournal,
    findVerifiedClerkAccount: async (address) => address === email ? reviewerIdentity : null });
  t.after(() => app.close());
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  app.db.prepare('UPDATE staff_users SET clerk_user_id=?, must_change_password=0 WHERE username=?').run('user_ReferenceAgencyAdmin', 'tester');
  const paHost = 'pennsylvania-demo.localhost';
  app.agencyDbs.get('synthetic-alt').prepare('UPDATE staff_users SET clerk_user_id=?, must_change_password=0 WHERE username=?')
    .run('user_ReferenceAgencyAdmin', 'tester');
  const post = (path, body) => app.call(path, { method: 'POST', body });
  assert.equal((await app.call(platform)).status, 401);
  identity = 'user_ReferenceAgencyAdmin';
  assert.equal((await app.call(platform)).status, 403);
  assert.equal((await app.call('/api/entry')).json.canPublishSharedPolicy, false);
  const original = await app.call(active);
  assert.equal(original.status, 200, original.text);
  const shared = original.json.references.find(({ id }) => id === 'ctc-irs-2026-v1');
  const submitted = await post('/api/program-reference-suggestions', {
    destination: 'platform', referenceId: shared.id, contentHash: shared.contentHash,
    sourceCitation: 'Synthetic credit instructions', suggestion: 'Request a review of the next tax-year dates.',
  });
  assert.equal(submitted.status, 201, submitted.text);
  assert.deepEqual((await app.call('/api/program-reference-suggestions')).json.suggestions, []);
  assert.equal((await app.call(`${platform}/suggestions`)).status, 403);
  identity = ownerIdentity;
  const grant = await post(`${platform}/publishers`, { email, label: 'Synthetic Reviewer' });
  assert.equal(grant.status, 201, grant.text);
  identity = reviewerIdentity;
  assert.equal((await app.call(platform)).status, 200);
  assert.equal((await app.call('/api/entry')).json.canPublishSharedPolicy, true);
  assert.equal((await app.call(`${platform}/publishers`)).status, 403);
  assert.equal((await app.call(agency)).status, 403);
  assert.equal((await app.call(`${platform}/suggestions`)).json.suggestions[0].id, submitted.json.id);
  assert.equal((await post(`${platform}/suggestions/${submitted.json.id}/review`, {})).status, 200);
  assert.deepEqual((await app.call(`${platform}/suggestions`)).json.suggestions, []);
  const options = await app.call(platform);
  const template = options.json.references.find(({ id }) => id === shared.id);
  const next = replacement(template, { mode: 'add', from: '2027-01-01', through: '2027-12-31' });
  const preview = await post(`${platform}/preview`, next);
  assert.equal(preview.status, 200, preview.text);
  assert.deepEqual(preview.json.findings, []);
  const released = await post(`${platform}/publish`, bodyFor(next, preview.json));
  assert.equal(released.status, 201, released.text);
  const { rows: releaseRows } = await control.pool.query(
    'SELECT payload FROM program_reference_releases WHERE release_id = $1',
    [released.json.releaseId],
  );
  assert.equal(releaseRows.length, 1);
  const savedSharedRelease = JSON.parse(releaseRows[0].payload);
  const savedSharedReference = savedSharedRelease.records.find(({ id }) => id === released.json.referenceId);
  assert.equal(savedSharedReference.reviewEvidence.verifiedBy, `platform-policy-publisher:${grant.json.id}`);
  assert.equal(savedSharedReference.reviewEvidence.verifiedAt, savedSharedRelease.at.slice(0, 10));
  assert.equal((await post(`${platform}/publish`, bodyFor(next, preview.json))).json.error, 'reference_preview_required');
  identity = 'user_ReferenceAgencyAdmin';
  for (const host of ['127.0.0.1', paHost]) {
    const response = await app.call(active, { headers: { host } });
    assert.equal(response.status, 200, response.text);
    assert.ok(response.json.references.some(({ id }) => id === released.json.referenceId));
  }
  assert.equal((await post(`${platform}/publish`, bodyFor(next, preview.json))).status, 403);
  identity = ownerIdentity;
  assert.equal((await post(`${platform}/publishers/${grant.json.id}/revoke`, {})).status, 200);
  identity = reviewerIdentity;
  assert.equal((await app.call(platform)).status, 403);
  assert.equal((await app.call('/api/entry')).json.canPublishSharedPolicy, false);
  assert.equal((await verifyPostgresAuditLog(control.pool)).ok, true);
  const publishers = await control.pool.query('SELECT label FROM program_reference_publishers');
  assert.ok(!publishers.rows[0].label.includes(email));
});
