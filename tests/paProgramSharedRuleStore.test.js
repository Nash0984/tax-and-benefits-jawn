import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';
import { PA_SHARED_RULE_PROGRAMS } from '../src/rules/shared/paProgramStore.js';

test('Pennsylvania shared rules load from the platform database with per-record authority citations', (t) => {
  const db = openPlatformDatabase(':memory:');
  t.after(() => db.close());
  const platform = createPlatformOwner({ db, clock: () => new Date('2026-12-13T12:00:00.000Z') });

  const stored = db.prepare(`SELECT program_code, jurisdiction_code, record_sha256, record_json
    FROM platform_pa_shared_rule_records ORDER BY program_code`).all();
  assert.equal(stored.length, PA_SHARED_RULE_PROGRAMS.length);
  assert.deepEqual(stored.map(({ program_code }) => program_code), [...PA_SHARED_RULE_PROGRAMS].sort());
  assert.ok(stored.every(({ jurisdiction_code, record_sha256 }) =>
    jurisdiction_code === 'PA' && /^[a-f0-9]{64}$/.test(record_sha256)));

  for (const program of PA_SHARED_RULE_PROGRAMS) {
    const record = platform.sharedRuleRelease.list({ program, jurisdiction: 'PA', limit: 10 }).records[0];
    assert.equal(record.source.storage, 'platform-database');
    assert.equal(record.sourceStatus, 'valid');
    assert.ok(record.origins.some(({ path }) => path.startsWith('https://www.pa.gov/')));
    assert.ok(record.citations.some(({ url }) => url?.startsWith('https://www.pa.gov/')));
    const resolved = platform.sharedRuleRelease.resolve(record.id, {
      program, jurisdiction: 'PA', on: '2026-12-13',
    });
    assert.equal(resolved.record.id, record.id);
    assert.equal(resolved.version.evidence.tier, 0);
  }
});

test('a stored Pennsylvania shared rule cannot drift from its verified source', (t) => {
  const db = openPlatformDatabase(':memory:');
  t.after(() => db.close());
  createPlatformOwner({ db });
  db.prepare(`UPDATE platform_pa_shared_rule_records SET record_json=replace(record_json, '350', '351')
    WHERE program_code='spbp'`).run();

  assert.throws(() => createPlatformOwner({ db }), {
    code: 'platform_pa_shared_rules_invalid',
  });
});
