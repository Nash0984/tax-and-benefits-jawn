import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createPostgresPlatformOwner } from '../src/platform/postgresPlatformOwner.js';
import { createPostgresPaProgramSharedRuleStore } from '../src/rules/shared/postgresPaProgramStore.js';
import { installedSharedRules } from '../src/rules/shared/release.js';
import { PA_SHARED_RULE_PROGRAMS, verifiedPaSharedRuleRecords } from '../src/rules/shared/paProgramData.js';

class MemoryPostgresPool {
  constructor() {
    this.release = null;
    this.records = [];
    this.tablesInstalled = false;
    this.statements = [];
    this.client = {
      query: (sql, values) => this.query(sql, values),
      release: () => {},
    };
  }

  async connect() {
    return this.client;
  }

  async query(sql, values = []) {
    this.statements.push(sql);
    const normalized = sql.replace(/\s+/g, ' ').trim();
    if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }
    if (normalized.includes('CREATE TABLE IF NOT EXISTS platform_pa_shared_rule_releases')) {
      this.tablesInstalled = true;
      return { rows: [], rowCount: 0 };
    }
    if (!this.tablesInstalled && normalized.startsWith('SELECT')) {
      const error = new Error('relation does not exist');
      error.code = '42P01';
      throw error;
    }
    if (normalized.startsWith('SELECT repository, revision FROM platform_pa_shared_rule_releases')) {
      return { rows: this.release?.manifestSha256 === values[0]
        ? [{ repository: this.release.repository, revision: this.release.revision }]
        : [] };
    }
    if (normalized.startsWith('SELECT source_path, record_id, program_code, jurisdiction_code')) {
      return { rows: this.records
        .filter((row) => row.manifest_sha256 === values[0])
        .sort((left, right) => left.source_path.localeCompare(right.source_path))
        .map(({ source_path, record_id, program_code, jurisdiction_code, record_sha256, record_json }) => ({
          source_path, record_id, program_code, jurisdiction_code, record_sha256, record_json,
        })) };
    }
    if (normalized.startsWith('INSERT INTO platform_pa_shared_rule_releases')) {
      const [manifestSha256, repository, revision, createdAt] = values;
      this.release = { manifestSha256, repository, revision, createdAt };
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith('INSERT INTO platform_pa_shared_rule_records')) {
      const [manifest_sha256, source_path, record_id, program_code, jurisdiction_code, record_sha256, record_json] = values;
      this.records.push({
        manifest_sha256, source_path, record_id, program_code, jurisdiction_code, record_sha256, record_json,
      });
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unexpected PostgreSQL test query: ${normalized}`);
  }

  async end() {}
}

test('the explicit PostgreSQL migration installs verified PA records once', async () => {
  const pool = new MemoryPostgresPool();
  const store = createPostgresPaProgramSharedRuleStore({
    pool,
    clock: () => new Date('2026-12-14T12:00:00.000Z'),
  });

  assert.equal(pool.statements.length, 0, 'constructing the store must not contact or write to PostgreSQL');
  const installed = await store.migrate();
  assert.equal(installed.alreadyInstalled, false);
  assert.equal(installed.recordCount, PA_SHARED_RULE_PROGRAMS.length);

  const repeated = await store.migrate();
  assert.equal(repeated.alreadyInstalled, true);
  assert.equal(repeated.recordCount, PA_SHARED_RULE_PROGRAMS.length);
  assert.equal(pool.records.length, PA_SHARED_RULE_PROGRAMS.length);

  const loaded = await store.load();
  for (const program of PA_SHARED_RULE_PROGRAMS) {
    const record = loaded.release.list({ program, jurisdiction: 'PA', limit: 10 }).records[0];
    assert.equal(record.source.storage, 'platform-database');
    assert.equal(record.sourceStatus, 'valid');
    assert.ok(record.citations.some(({ url }) => url?.startsWith('https://www.pa.gov/')));
    assert.equal(loaded.release.resolve(record.id, {
      program, jurisdiction: 'PA', on: '2026-12-13',
    }).record.id, record.id);
  }
});

test('the PostgreSQL reader rejects missing or changed records without falling back', async () => {
  const pool = new MemoryPostgresPool();
  const sourceRelease = installedSharedRules();
  const store = createPostgresPaProgramSharedRuleStore({ pool, sourceRelease });

  await assert.rejects(store.load(), { code: 'platform_pa_shared_rules_invalid' });
  await store.migrate();
  pool.records[0].record_json = `${pool.records[0].record_json} `;
  await assert.rejects(store.load(), { code: 'platform_pa_shared_rules_invalid' });
});

test('the PostgreSQL owner and agency registry use the supplied shared-rule release', async () => {
  const pool = new MemoryPostgresPool();
  const store = createPostgresPaProgramSharedRuleStore({ pool });
  await store.migrate();
  const release = (await store.load()).release;
  const owner = createPostgresPlatformOwner({ pool, sharedRuleRelease: release });

  assert.equal(owner.sharedRuleRelease, release);
  assert.equal(owner.agencyRegistry.sharedRuleRelease, release);
});

test('the manual migration command refuses to connect without database confirmation', () => {
  const result = spawnSync(process.execPath, ['scripts/migrate-pa-shared-rules.js'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '' },
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Refusing to write/);
  assert.doesNotMatch(result.stderr, /postgres(?:ql)?:\/\/|password/i);
});

test('PostgreSQL migration rows preserve the exact verified source bytes', () => {
  const sourceRelease = installedSharedRules();
  const expected = verifiedPaSharedRuleRecords(sourceRelease);
  assert.equal(expected.length, PA_SHARED_RULE_PROGRAMS.length);
  assert.match(sourceRelease.identity.manifestSha256, /^[a-f0-9]{64}$/);
  for (const { sourcePath, recordSha256, recordJson } of expected) {
    const bytes = readFileSync(new URL(`../rules/shared/${sourcePath}`, import.meta.url));
    assert.equal(recordJson, bytes.toString('utf8'), sourcePath);
    assert.equal(recordSha256, createHash('sha256').update(bytes).digest('hex'), sourcePath);
  }
});
