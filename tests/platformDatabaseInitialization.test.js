import assert from 'node:assert/strict';
import test from 'node:test';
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
    'adaptive_interview_drafts', 'workspace_preferences',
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
});
