import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { createPostgresRuleSourceCatalogMigration } from '../src/platform/postgresRuleSourceCatalogMigration.js';
import { RULE_SOURCE_CATALOG } from '../src/platform/ruleSourceCatalog.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

test('the manual PostgreSQL catalog migration installs and preserves all source metadata', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(() => fixture.close());
  const migration = createPostgresRuleSourceCatalogMigration({
    pool: fixture.pool,
    clock: () => new Date('2026-12-14T12:00:00.000Z'),
  });

  assert.equal(migration.recordCount, RULE_SOURCE_CATALOG.length);
  const { rows: before } = await fixture.pool.query(
    'SELECT COUNT(*)::int AS count FROM platform_rule_source WHERE is_current = 1',
  );
  assert.equal(before[0].count, 0);

  const installed = await migration.migrate();
  assert.deepEqual(installed, { recordCount: RULE_SOURCE_CATALOG.length, alreadyInstalled: false });
  const { rows: currentRows } = await fixture.pool.query(
    'SELECT id FROM platform_rule_source WHERE is_current = 1 ORDER BY id LIMIT 1',
  );
  const sourceId = currentRows[0].id;
  await fixture.pool.query(
    `UPDATE platform_rule_source
     SET source_review_status = 'primary_source_checked',
         transfer_status = 'selected',
         citation = 'Owner-reviewed source citation.'
     WHERE id = $1`,
    [sourceId],
  );

  const repeated = await migration.migrate();
  assert.deepEqual(repeated, { recordCount: RULE_SOURCE_CATALOG.length, alreadyInstalled: true });
  const { rows: preservedReview } = await fixture.pool.query(
    'SELECT source_review_status, transfer_status, citation FROM platform_rule_source WHERE id = $1',
    [sourceId],
  );
  assert.deepEqual(preservedReview[0], {
    source_review_status: 'primary_source_checked',
    transfer_status: 'selected',
    citation: 'Owner-reviewed source citation.',
  });
});

test('the manual PostgreSQL catalog migration refuses to connect without database confirmation', () => {
  const result = spawnSync(process.execPath, ['scripts/migrate-platform-rule-source-catalog.js'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '' },
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Refusing to write/);
  assert.doesNotMatch(result.stderr, /postgres(?:ql)?:\/\/|password/i);
});
