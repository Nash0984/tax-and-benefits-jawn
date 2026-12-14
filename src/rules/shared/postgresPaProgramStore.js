import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AppError } from '../../errors.js';
import { withPostgresTransaction } from '../../database/postgresPool.js';
import { installedSharedRules, sharedRuleHash } from './release.js';
import { PA_SHARED_RULE_PROGRAMS, verifiedPaSharedRuleRecords } from './paProgramStore.js';

const MIGRATION_SQL = readFileSync(
  fileURLToPath(new URL('../../database/postgresMigrations/20261214_pa_shared_rules.sql', import.meta.url)),
  'utf8',
);

const fail = (message) => {
  throw new AppError(503, 'platform_pa_shared_rules_invalid', message);
};

function verifyStoredRelease(releaseRow, storedRows, expected, sourceRelease) {
  if (!releaseRow
    || releaseRow.repository !== sourceRelease.identity.repository
    || releaseRow.revision !== sourceRelease.identity.revision) {
    fail('The stored Pennsylvania shared-rule release identity does not match the verified source.');
  }
  if (storedRows.length !== expected.length) {
    fail('The stored Pennsylvania shared-rule release is incomplete.');
  }

  const expectedByPath = new Map(expected.map((row) => [row.sourcePath, row]));
  const seenPaths = new Set();
  for (const row of storedRows) {
    const source = expectedByPath.get(row.source_path);
    if (!source || seenPaths.has(row.source_path) || row.record_id !== source.recordId
      || row.program_code !== source.programCode
      || row.jurisdiction_code !== source.jurisdictionCode || row.record_sha256 !== source.recordSha256
      || row.record_json !== source.recordJson || sharedRuleHash(row.record_json) !== row.record_sha256) {
      fail('A stored Pennsylvania shared-rule record does not match its verified source.');
    }
    seenPaths.add(row.source_path);
  }
  if (seenPaths.size !== expectedByPath.size) {
    fail('The stored Pennsylvania shared-rule release is incomplete.');
  }
}

export function createPostgresPaProgramSharedRuleStore({
  pool,
  sourceRelease = installedSharedRules(),
  clock = () => new Date(),
} = {}) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') {
    throw new TypeError('A PostgreSQL pool is required for Pennsylvania shared rules.');
  }

  const manifestSha256 = sourceRelease.identity.manifestSha256;
  const expected = verifiedPaSharedRuleRecords(sourceRelease);

  async function readStoredRelease(client = pool) {
    const { rows: releaseRows } = await client.query(
      `SELECT repository, revision FROM platform_pa_shared_rule_releases
       WHERE manifest_sha256 = $1`,
      [manifestSha256],
    );
    const { rows: storedRows } = await client.query(
      `SELECT source_path, record_id, program_code, jurisdiction_code, record_sha256, record_json
       FROM platform_pa_shared_rule_records
       WHERE manifest_sha256 = $1
       ORDER BY source_path`,
      [manifestSha256],
    );
    return { releaseRow: releaseRows[0], storedRows };
  }

  function createRelease(storedRows, releaseRow) {
    verifyStoredRelease(releaseRow, storedRows, expected, sourceRelease);
    const entries = storedRows.map((row) => {
      return {
        record: JSON.parse(row.record_json),
        source: {
          repository: releaseRow.repository,
          revision: releaseRow.revision,
          path: row.source_path,
          sha256: row.record_sha256,
          storage: 'platform-database',
        },
      };
    });
    return sourceRelease.withReplacements({
      programs: PA_SHARED_RULE_PROGRAMS,
      jurisdictions: ['PA'],
      entries,
      provenance: {
        storage: 'platform-database',
        manifestSha256,
        programCodes: [...PA_SHARED_RULE_PROGRAMS],
      },
    });
  }

  async function load() {
    try {
      const { releaseRow, storedRows } = await readStoredRelease();
      return Object.freeze({
        manifestSha256,
        recordCount: storedRows.length,
        release: createRelease(storedRows, releaseRow),
      });
    } catch (error) {
      if (error?.code === '42P01') {
        fail('The Pennsylvania shared-rule migration is not installed in this database.');
      }
      throw error;
    }
  }

  async function migrate() {
    return withPostgresTransaction(pool, async (client) => {
      await client.query(MIGRATION_SQL);
      const { releaseRow, storedRows } = await readStoredRelease(client);

      if (releaseRow) {
        verifyStoredRelease(releaseRow, storedRows, expected, sourceRelease);
        return Object.freeze({ manifestSha256, recordCount: storedRows.length, alreadyInstalled: true });
      }
      if (storedRows.length !== 0) {
        fail('Pennsylvania shared-rule records exist without their release identity.');
      }

      await client.query(
        `INSERT INTO platform_pa_shared_rule_releases
         (manifest_sha256, repository, revision, created_at)
         VALUES ($1, $2, $3, $4)`,
        [manifestSha256, sourceRelease.identity.repository, sourceRelease.identity.revision, clock().toISOString()],
      );
      for (const row of expected) {
        await client.query(
          `INSERT INTO platform_pa_shared_rule_records
           (manifest_sha256, source_path, record_id, program_code, jurisdiction_code, record_sha256, record_json)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [manifestSha256, row.sourcePath, row.recordId, row.programCode,
            row.jurisdictionCode, row.recordSha256, row.recordJson],
        );
      }

      const inserted = await readStoredRelease(client);
      verifyStoredRelease(inserted.releaseRow, inserted.storedRows, expected, sourceRelease);
      return Object.freeze({ manifestSha256, recordCount: inserted.storedRows.length, alreadyInstalled: false });
    });
  }

  return Object.freeze({ manifestSha256, recordCount: expected.length, load, migrate });
}
