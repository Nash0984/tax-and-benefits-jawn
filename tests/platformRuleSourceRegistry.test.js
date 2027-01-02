import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyPostgresAuditLog } from '../src/audit/postgresAuditLog.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

const OWNER = 'user_RegistryOwner';
const AGENCY_ADMIN = 'user_RegistryAgencyAdmin';

async function fixture(t) {
  const database = await createPostgresPlatformFixture({ seedRuleSourceCatalog: true });
  const { pool, platform } = database;
  const setup = await platform.issueSetup();
  await platform.claim({ code: setup.code }, OWNER);
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
    programReferenceStore: createProgramReferenceStore(),
  });
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  t.after(async () => { await app.close(); await database.close(); });
  return {
    ...app,
    db: pool,
    platform,
    identity: (value) => { identity = value; },
  };
}

test('source registry retains separate repository variants and cannot activate candidate rules', async (t) => {
  const database = await createPostgresPlatformFixture({ seedRuleSourceCatalog: true });
  t.after(database.close);
  const { pool: db, platform } = database;
  const setup = await platform.issueSetup();
  await platform.claim({ code: setup.code }, OWNER);
  const firstPage = await platform.listRuleSources(OWNER, { limit: 100, offset: 0 });
  const secondPage = await platform.listRuleSources(OWNER, { limit: 100, offset: 100 });
  const allSources = [...firstPage.sources, ...secondPage.sources];
  const result = { ...firstPage, sources: allSources };
  assert.equal(result.repositories.length, 18);
  assert.equal(result.sources.length, 107);
  assert.ok(result.sources.every((source) => source.executable === false
    && source.sourceReviewStatus === 'unreviewed'
    && source.transferStatus === 'not_started'));
  const driveSources = result.sources.filter((source) => source.sourceKind === 'google_drive');
  assert.equal(driveSources.length, 67);
  assert.ok(driveSources.every((source) => source.paths.length === 1
    && source.paths[0].location === 'google_drive'
    && source.paths[0].url.startsWith('https://')
    && source.paths[0].fileId
    && source.paths[0].modifiedAt));
  assert.ok(driveSources.some((source) => source.title === 'JAWN project intake archive and file registry'
    && source.notes.includes('134 files in 8 batches')
    && source.notes.includes('not code already in this app')));
  assert.ok(driveSources.some((source) => source.title === 'Portfolio software design and verification — 2026-11-12'
    && source.notes.includes('capability atlas')));
  assert.ok(driveSources.some((source) => source.title === 'JAWN Private Inventories — 2026-11-12'
    && source.notes.includes('capped or incomplete listings')));
  assert.equal(result.sources.some((source) => source.repository === 'jawnarch'
    && source.title.includes('neuro-symbolic')), true);
  assert.equal(result.sources.some((source) => source.repository === 'jawnarch'
    && source.title.includes('explicit rules-as-code source registry')), true);
  assert.equal(result.sources.some((source) => source.repository === 'JAWNmono1'
    && source.title.includes('neuro-symbolic')), true);
  assert.equal(result.sources.some((source) => source.repository === 'qc_platform'
    && source.category === 'staged_policy_data'), true);
  const currentPortfolioAtlas = result.sources.find((source) => source.repository === 'apsllccode'
    && source.category === 'portfolio_capability_map'
    && source.title === 'Existing portfolio capability atlas and evidence ledger');
  assert.ok(currentPortfolioAtlas);
  assert.ok(currentPortfolioAtlas.paths.some((path) => path.path.endsWith('/atlas.md')));
  assert.ok(currentPortfolioAtlas.notes.includes('31 unassessed'));
  const limitedRepository = result.sources.find((source) => source.repository === 'qc_platform_ag');
  assert.ok(limitedRepository);
  assert.equal(limitedRepository.paths.length, 1);
  assert.ok(limitedRepository.notes.includes('one README'));
  assert.equal(result.repositories.find((repository) => repository.name === 'apsllccode').commit,
    'dd3945552803a75fe40cf892d6b7420f00cb04c2');
  const currentWorkspaceSource = result.sources.find((source) => source.repository === 'income-verification-screens');
  assert.ok(currentWorkspaceSource.paths.every((path) => path.location === 'workspace' && path.url === null));
  const emptyScan = result.sources.find((source) => source.repository === 'og2');
  assert.equal(emptyScan.paths.length, 0);
  assert.equal((await verifyPostgresAuditLog(db)).ok, true);

  const repeatedFirst = await platform.listRuleSources(OWNER, { limit: 100, offset: 0 });
  const repeatedSecond = await platform.listRuleSources(OWNER, { limit: 100, offset: 100 });
  assert.equal(repeatedFirst.sources.length + repeatedSecond.sources.length, result.sources.length);
});

test('only the platform owner can browse, update, or inspect source history', async (t) => {
  const app = await fixture(t);
  for (const [identity, status] of [[null, 401], [AGENCY_ADMIN, 403], ['user_RegistryStranger', 403]]) {
    app.identity(identity);
    assert.equal((await app.call('/api/platform/rule-sources')).status, status);
  }

  app.identity(OWNER);
  const listing = await app.call('/api/platform/rule-sources?program=SNAP&limit=5');
  assert.equal(listing.status, 200, listing.text);
  assert.equal(listing.json.limit, 5);
  assert.ok(listing.json.sources.length <= 5);
  const source = listing.json.sources[0];
  assert.equal((await app.call(`/api/platform/rule-sources/${source.id}/history`)).status, 200);

  const payload = {
    sourceReviewStatus: 'primary_source_checked',
    transferStatus: 'selected',
    primarySourceUrl: 'https://www.fns.usda.gov/snap/eligibility',
    citation: 'USDA FNS SNAP eligibility page, household eligibility section.',
    reviewNote: 'Checked the official source location; applicability still requires rule-specific legal review.',
    transferReference: '',
    reason: 'Recorded the citation for owner review.',
  };
  const update = await app.call(`/api/platform/rule-sources/${source.id}`, { method: 'POST', body: payload });
  assert.equal(update.status, 200, update.text);
  assert.equal(update.json.sourceReviewStatus, 'primary_source_checked');
  assert.equal(update.json.transferStatus, 'selected');
  assert.equal(update.json.executable, false);
  assert.equal((await verifyPostgresAuditLog(app.db)).ok, true);

  const history = await app.call(`/api/platform/rule-sources/${source.id}/history`);
  assert.equal(history.json.events.length, 1);
  assert.equal(history.json.events[0].reason, payload.reason);
  app.identity(AGENCY_ADMIN);
  assert.equal((await app.call(`/api/platform/rule-sources/${source.id}/history`)).status, 403);
});

test('source review and transfer fields reject incomplete evidence and unsafe URLs', async (t) => {
  const app = await fixture(t);
  app.identity(OWNER);
  const listing = await app.call('/api/platform/rule-sources?repository=income-verification-screens');
  const source = listing.json.sources[0];
  const base = {
    sourceReviewStatus: 'primary_source_checked',
    transferStatus: 'not_started',
    primarySourceUrl: '',
    citation: '',
    reviewNote: '',
    transferReference: '',
    reason: 'Trying an incomplete source update.',
  };
  for (const change of [
    { primarySourceUrl: 'javascript:alert(1)' },
    { primarySourceUrl: 'http://example.gov/policy', citation: 'Specific official section and page.' },
    { primarySourceUrl: 'https://user:pass@example.gov/policy', citation: 'Specific official section and page.' },
    { primarySourceUrl: 'https://example.gov/policy', citation: 'Specific official section and page.', reviewNote: 'Short.' },
    { transferStatus: 'ported' },
    { unexpected: true },
  ]) {
    const response = await app.call(`/api/platform/rule-sources/${source.id}`, {
      method: 'POST',
      body: { ...base, primarySourceUrl: 'https://example.gov/policy', citation: 'Specific official section and page.', reviewNote: 'Review note with enough detail.', ...change },
    });
    assert.equal(response.status, 400, response.text);
  }
  const rejection = await app.call(`/api/platform/rule-sources/${source.id}`, {
    method: 'POST',
    body: {
      sourceReviewStatus: 'do_not_use',
      transferStatus: 'not_started',
      primarySourceUrl: 'https://example.gov/policy',
      citation: 'Specific official section and page.',
      reviewNote: 'The owner has not approved rejecting this rule.',
      transferReference: '',
      reason: 'A rejection needs chat approval.',
    },
  });
  assert.equal(rejection.status, 409);
  assert.equal(rejection.json.error, 'owner_chat_confirmation_required');
  const unchanged = await app.call(`/api/platform/rule-sources?repository=income-verification-screens`);
  assert.equal(unchanged.json.sources[0].sourceReviewStatus, 'unreviewed');
  assert.equal((await verifyPostgresAuditLog(app.db)).ok, true);
});

test('shared rule currentness is owner-only, filtered safely, and reports release evidence', async (t) => {
  const app = await fixture(t);
  for (const [identity, status] of [[null, 401], [AGENCY_ADMIN, 403], ['user_RegistryStranger', 403]]) {
    app.identity(identity);
    assert.equal((await app.call('/api/platform/rule-currentness')).status, status);
    assert.equal((await app.call('/api/platform/program-reference-currentness')).status, status);
  }

  app.identity(OWNER);
  const unreviewed = await app.call('/api/platform/rule-currentness?status=not_reviewed&limit=5');
  assert.equal(unreviewed.status, 200, unreviewed.text);
  assert.ok(unreviewed.json.records.length);
  assert.equal(unreviewed.json.records.every((row) => row.status === 'not_reviewed' && row.reviewMark === 'not yet reviewed'), true);
  const unresolved = await app.call('/api/platform/rule-currentness?status=app_setting&limit=5');
  assert.equal(unresolved.status, 200, unresolved.text);
  assert.equal(unresolved.json.records.length, 5);
  assert.equal(unresolved.json.records.every((row) => row.status === 'app_setting' && row.reviewMark === undefined
    && row.settingMark === 'app setting, no law sets it'), true);
  assert.equal(unresolved.json.asOf, '2026-11-06');
  assert.equal(Object.values(unresolved.json.counts).reduce((sum, value) => sum + value, 0), 9918);
  assert.ok(unresolved.json.records.every((row) => row.program && row.jurisdiction
    && row.effective && row.evidence && Array.isArray(row.controllingSources)));

  const reviewed = await app.call('/api/platform/rule-currentness?status=current&program=SNAP&jurisdiction=US&limit=1');
  assert.equal(reviewed.status, 200, reviewed.text);
  assert.equal(reviewed.json.records.length, 1);
  assert.equal(reviewed.json.records[0].status, 'current');
  assert.ok(reviewed.json.records[0].evidence.verifiedAt);
  assert.ok(reviewed.json.records[0].evidence.verifiedBy);

  const references = await app.call('/api/platform/program-reference-currentness?status=not_reviewed&limit=5');
  assert.equal(references.status, 200, references.text);
  assert.equal(references.json.records.length, 5);
  assert.equal(references.json.records.every((row) => row.recordType === 'program-reference'
    && row.status === 'not_reviewed' && row.reviewMark === 'not yet reviewed'
    && row.evidence.sourceEvidenceStatus === 'valid' && row.evidence.missingReviewEvidence === true), true);
  assert.ok(Array.isArray(references.json.records[0].value));
  assert.ok(references.json.records[0].controllingSources[0].citation);
  assert.ok(Object.values(references.json.counts).reduce((sum, value) => sum + value, 0) >= references.json.total);

  for (const path of [
    '/api/platform/rule-currentness?unknown=1',
    '/api/platform/rule-currentness?status=unexpected',
    '/api/platform/rule-currentness?limit=101',
    '/api/platform/rule-currentness?limit=1&limit=2',
    '/api/platform/rule-currentness?asOf=2026-02-30',
    '/api/platform/program-reference-currentness?unknown=1',
    '/api/platform/program-reference-currentness?status=unexpected',
    '/api/platform/program-reference-currentness?limit=101',
    '/api/platform/program-reference-currentness?limit=1&limit=2',
    '/api/platform/program-reference-currentness?asOf=2026-02-30',
  ]) assert.equal((await app.call(path)).status, 400);
});

test('source filters are allow-listed, bounded, and return stable pagination', async (t) => {
  const app = await fixture(t);
  app.identity(OWNER);
  for (const path of [
    '/api/platform/rule-sources?unknown=1',
    '/api/platform/rule-sources?limit=101',
    '/api/platform/rule-sources?limit=1&limit=2',
    `/api/platform/rule-sources?search=${'x'.repeat(201)}`,
  ]) assert.equal((await app.call(path)).status, 400);

  const first = await app.call('/api/platform/rule-sources?limit=2&offset=0');
  const second = await app.call('/api/platform/rule-sources?limit=2&offset=2');
  assert.equal(first.json.total, 107);
  assert.ok(first.json.categories.includes('authority_register'));
  assert.ok(first.json.categories.includes('source_evidence_catalog'));
  assert.ok(first.json.programs.includes('MEDICAID'));
  assert.equal(first.json.sources.length, 2);
  assert.equal(second.json.sources.length, 2);
  assert.notEqual(first.json.sources[0].id, second.json.sources[0].id);
});

test('tampered platform audit log blocks source registry writes', async (t) => {
  const app = await fixture(t);
  app.identity(OWNER);
  const listing = await app.call('/api/platform/rule-sources?limit=1');
  const source = listing.json.sources[0];
  await app.db.query("UPDATE audit_log SET details_json='{\"tampered\":true}' WHERE seq=(SELECT MAX(seq) FROM audit_log)");
  assert.equal((await verifyPostgresAuditLog(app.db)).ok, false);
  const response = await app.call(`/api/platform/rule-sources/${source.id}`, {
    method: 'POST',
    body: {
      sourceReviewStatus: 'unreviewed',
      transferStatus: 'not_started',
      primarySourceUrl: '',
      citation: '',
      reviewNote: '',
      transferReference: '',
      reason: 'Test tamper detection.',
    },
  });
  assert.equal(response.status, 503);
  assert.equal(response.json.error, 'platform_audit_unavailable');
});
