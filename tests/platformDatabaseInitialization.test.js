import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { setupPlatformDatabase } from '../src/database/postgresSetup.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

test('PostgreSQL platform initialization creates the current schema and agency baseline', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(() => fixture.close());
  const { rows } = await fixture.pool.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = $2',
    [fixture.schemaName, 'BASE TABLE'],
  );
  const tables = new Set(rows.map(({ table_name: tableName }) => tableName));

  for (const name of [
    'platform_owner_accounts', 'platform_agency_registry', 'platform_agency_program_relationships',
    'platform_agency_jurisdiction_authorities', 'platform_agency_rule_attributions',
    'platform_authority_record', 'platform_rule_source', 'program_parameter_candidate_batches',
    'verified_program_references', 'program_reference_releases', 'program_reference_publishers',
    'adaptive_interview_drafts', 'workspace_preferences', 'platform_medicaid_renewal_rule_records',
  ]) assert.ok(tables.has(name), `missing current platform table: ${name}`);

  assert.ok(!tables.has('platform_schema_migrations'));
  assert.ok(!tables.has('platform_pa_shared_rule_releases'));
  assert.ok(!tables.has('platform_pa_shared_rule_records'));
  const { rows: agencyRows } = await fixture.pool.query('SELECT COUNT(*)::int AS count FROM platform_agency_registry');
  assert.equal(agencyRows[0].count, 5);
  const { rows: sourceRows } = await fixture.pool.query(
    'SELECT COUNT(*)::int AS count FROM platform_rule_source WHERE is_current = 1',
  );
  assert.equal(sourceRows[0].count, 0);
  const { rows: ruleRows } = await fixture.pool.query(
    'SELECT COUNT(*)::int AS count FROM platform_medicaid_renewal_rule_records',
  );
  assert.equal(ruleRows[0].count, 21);
});

test('reapplying PostgreSQL setup preserves owner records and does not duplicate seeds', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(() => fixture.close());
  const owner = ['owner-fixture', 'user_fixture', 'initial', '2026-12-01T00:00:00.000Z'];
  await fixture.pool.query(
    `INSERT INTO platform_owner_accounts (id, clerk_id, owner_type, created_at)
     VALUES ($1, $2, $3, $4)`,
    owner,
  );
  const seededRule = await fixture.pool.query(`SELECT record_json FROM platform_medicaid_renewal_rule_records
    WHERE rule_id = $1 AND jurisdiction_code = $2`,
  ['medicaid.renewal.pa-ltss-hcbs-nfce', 'PA']);
  const changedRule = JSON.parse(seededRule.rows[0].record_json);
  changedRule.versions[0].notes += ' PostgreSQL retains reviewed updates.';
  const changedRuleJson = JSON.stringify(changedRule);
  const changedRuleHash = createHash('sha256').update(changedRuleJson).digest('hex');
  await fixture.pool.query(`UPDATE platform_medicaid_renewal_rule_records
    SET record_json = $1, content_sha256 = $2
    WHERE rule_id = $3 AND jurisdiction_code = $4`,
  [changedRuleJson, changedRuleHash, changedRule.id, changedRule.jurisdiction]);
  const { rows: before } = await fixture.pool.query('SELECT COUNT(*)::int AS count FROM platform_agency_registry');
  await setupPlatformDatabase(fixture.pool);
  const { rows: persisted } = await fixture.pool.query(
    'SELECT clerk_id FROM platform_owner_accounts WHERE id = $1',
    [owner[0]],
  );
  const { rows: after } = await fixture.pool.query('SELECT COUNT(*)::int AS count FROM platform_agency_registry');
  assert.equal(persisted[0].clerk_id, owner[1]);
  assert.equal(after[0].count, before[0].count);
  assert.equal(after[0].count, 5);
  const { rows: retainedRule } = await fixture.pool.query(`SELECT record_json FROM platform_medicaid_renewal_rule_records
    WHERE rule_id = $1 AND jurisdiction_code = $2`,
  ['medicaid.renewal.pa-ltss-hcbs-nfce', 'PA']);
  assert.match(JSON.parse(retainedRule[0].record_json).versions[0].notes, /PostgreSQL retains reviewed updates/);
});
