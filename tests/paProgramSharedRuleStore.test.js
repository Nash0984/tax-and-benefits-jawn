import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPostgresPaProgramSharedRuleStore } from '../src/rules/shared/postgresPaProgramStore.js';
import { PA_SHARED_RULE_PROGRAMS } from '../src/rules/shared/paProgramData.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

test('Pennsylvania shared rules load from PostgreSQL with per-record authority citations', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(fixture.close);
  const store = createPostgresPaProgramSharedRuleStore({
    pool: fixture.pool,
    clock: () => new Date('2026-12-13T12:00:00.000Z'),
  });
  const migrated = await store.migrate();
  assert.equal(migrated.alreadyInstalled, false);
  assert.equal(migrated.recordCount, PA_SHARED_RULE_PROGRAMS.length);

  const repeated = await store.migrate();
  assert.equal(repeated.alreadyInstalled, true);
  const loaded = await store.load();

  const { rows } = await fixture.pool.query(`SELECT program_code, jurisdiction_code, record_sha256, record_json
    FROM platform_pa_shared_rule_records ORDER BY program_code`);
  assert.equal(rows.length, PA_SHARED_RULE_PROGRAMS.length);
  assert.deepEqual(rows.map(({ program_code }) => program_code), [...PA_SHARED_RULE_PROGRAMS].sort());
  assert.ok(rows.every(({ jurisdiction_code, record_sha256 }) =>
    jurisdiction_code === 'PA' && /^[a-f0-9]{64}$/.test(record_sha256)));

  for (const program of PA_SHARED_RULE_PROGRAMS) {
    const record = loaded.release.list({ program, jurisdiction: 'PA', limit: 10 }).records[0];
    assert.equal(record.source.storage, 'platform-database');
    assert.equal(record.sourceStatus, 'valid');
    assert.ok(record.origins.some(({ path }) => path.startsWith('https://www.pa.gov/')));
    assert.ok(record.citations.some(({ url }) => url?.startsWith('https://www.pa.gov/')));
    const resolved = loaded.release.resolve(record.id, {
      program, jurisdiction: 'PA', on: '2026-12-13',
    });
    assert.equal(resolved.record.id, record.id);
    assert.equal(resolved.version.evidence.tier, 0);
  }
});

test('a stored Pennsylvania shared rule cannot drift from its verified source', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(fixture.close);
  const store = createPostgresPaProgramSharedRuleStore({ pool: fixture.pool });
  await store.migrate();
  await fixture.pool.query(`UPDATE platform_pa_shared_rule_records
    SET record_json = replace(record_json, '350', '351')
    WHERE program_code = 'spbp'`);

  await assert.rejects(store.load(), { code: 'platform_pa_shared_rules_invalid' });
});
