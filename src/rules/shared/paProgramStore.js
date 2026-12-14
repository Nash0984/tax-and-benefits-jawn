import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTransaction } from '../../database/openDatabase.js';
import { AppError } from '../../errors.js';
import {
  installedSharedRules,
  sharedRuleHash,
} from './release.js';

export const PA_SHARED_RULE_PROGRAMS = Object.freeze(['pace', 'ptrr', 'spbp', 'crdp']);

export const PA_SHARED_RULE_DATABASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS platform_pa_shared_rule_releases (
  manifest_sha256 TEXT PRIMARY KEY CHECK(length(manifest_sha256)=64),
  repository TEXT NOT NULL,
  revision TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS platform_pa_shared_rule_records (
  manifest_sha256 TEXT NOT NULL REFERENCES platform_pa_shared_rule_releases(manifest_sha256) ON DELETE RESTRICT,
  source_path TEXT NOT NULL,
  record_id TEXT NOT NULL,
  program_code TEXT NOT NULL,
  jurisdiction_code TEXT NOT NULL CHECK(jurisdiction_code='PA'),
  record_sha256 TEXT NOT NULL CHECK(length(record_sha256)=64),
  record_json TEXT NOT NULL CHECK(json_valid(record_json)),
  PRIMARY KEY(manifest_sha256, source_path),
  UNIQUE(manifest_sha256, record_id)
) STRICT;
CREATE INDEX IF NOT EXISTS platform_pa_shared_rule_lookup
  ON platform_pa_shared_rule_records(manifest_sha256, program_code, jurisdiction_code);
`;

const fail = (message) => {
  throw new AppError(503, 'platform_pa_shared_rules_invalid', message);
};
const rulesDirectory = fileURLToPath(new URL('../../../rules/shared/', import.meta.url));

export function verifiedPaSharedRuleRecords(release = installedSharedRules()) {
  if (!/^[a-f0-9]{64}$/.test(release.identity.manifestSha256 ?? '')) {
    fail('The Pennsylvania shared-rule source has no verified manifest identity.');
  }
  const programs = new Set(PA_SHARED_RULE_PROGRAMS);
  const entries = release.list({
    jurisdiction: 'PA',
    limit: release.identity.recordCount,
    includeCitations: false,
    includeOrigins: false,
  }).records
    .filter(({ program }) => programs.has(program));
  const foundPrograms = new Set(entries.map(({ program }) => program));
  if (PA_SHARED_RULE_PROGRAMS.some((program) => !foundPrograms.has(program))) {
    fail('A Pennsylvania shared-rule program is missing from the verified release source.');
  }
  const paths = new Set();
  return entries.map((entry) => {
    const sourcePath = entry.source?.path;
    if (typeof sourcePath !== 'string' || !sourcePath.startsWith('rules/PA/')
      || sourcePath.split('/').some((part) => ['.', '..'].includes(part)) || paths.has(sourcePath)) {
      fail('A Pennsylvania shared-rule source path is invalid or duplicated.');
    }
    paths.add(sourcePath);
    const recordJson = readFileSync(join(rulesDirectory, sourcePath), 'utf8');
    const recordSha256 = sharedRuleHash(recordJson);
    if (recordSha256 !== entry.source.sha256) {
      fail('A Pennsylvania shared-rule source changed after release verification.');
    }
    if (entry.sourceStatus !== 'valid') {
      fail('A Pennsylvania shared-rule record has incomplete or invalid legal source evidence.');
    }
    const record = JSON.parse(recordJson);
    if (record.program !== entry.program || record.jurisdiction !== 'PA' || record.id !== entry.id
      || !Array.isArray(record.origin) || record.origin.length === 0) {
      fail('A Pennsylvania shared-rule record has invalid identity or missing source provenance.');
    }
    return {
      sourcePath,
      recordId: record.id,
      programCode: record.program,
      jurisdictionCode: record.jurisdiction,
      recordSha256,
      recordJson,
    };
  });
}

export function createPaProgramSharedRuleStore({
  db,
  sourceRelease = installedSharedRules(),
  clock = () => new Date(),
} = {}) {
  if (!db) throw new TypeError('A platform database is required for Pennsylvania shared rules.');
  const manifestSha256 = sourceRelease.identity.manifestSha256;
  const expected = verifiedPaSharedRuleRecords(sourceRelease);
  const createdAt = clock().toISOString();

  withTransaction(db, () => {
    const current = db.prepare(`SELECT manifest_sha256, repository, revision
      FROM platform_pa_shared_rule_releases WHERE manifest_sha256=?`).get(manifestSha256);
    if (!current) {
      db.prepare(`INSERT INTO platform_pa_shared_rule_releases
        (manifest_sha256, repository, revision, created_at) VALUES(?,?,?,?)`)
        .run(manifestSha256, sourceRelease.identity.repository, sourceRelease.identity.revision, createdAt);
      const insert = db.prepare(`INSERT INTO platform_pa_shared_rule_records
        (manifest_sha256, source_path, record_id, program_code, jurisdiction_code, record_sha256, record_json)
        VALUES(?,?,?,?,?,?,?)`);
      for (const row of expected) {
        insert.run(manifestSha256, row.sourcePath, row.recordId, row.programCode,
          row.jurisdictionCode, row.recordSha256, row.recordJson);
      }
    } else if (current.repository !== sourceRelease.identity.repository
      || current.revision !== sourceRelease.identity.revision) {
      fail('The stored Pennsylvania shared-rule release identity conflicts with its verified source.');
    }

    const stored = db.prepare(`SELECT source_path, record_id, program_code, jurisdiction_code,
      record_sha256, record_json FROM platform_pa_shared_rule_records
      WHERE manifest_sha256=? ORDER BY source_path`).all(manifestSha256);
    if (stored.length !== expected.length) {
      fail('The stored Pennsylvania shared-rule release is incomplete.');
    }
    const expectedByPath = new Map(expected.map((row) => [row.sourcePath, row]));
    for (const row of stored) {
      const source = expectedByPath.get(row.source_path);
      if (!source || row.record_id !== source.recordId || row.program_code !== source.programCode
        || row.jurisdiction_code !== source.jurisdictionCode || row.record_sha256 !== source.recordSha256
        || row.record_json !== source.recordJson || sharedRuleHash(row.record_json) !== row.record_sha256) {
        fail('A stored Pennsylvania shared-rule record does not match its verified source.');
      }
    }
  });

  const releaseRow = db.prepare(`SELECT repository, revision FROM platform_pa_shared_rule_releases
    WHERE manifest_sha256=?`).get(manifestSha256);
  const entries = db.prepare(`SELECT source_path, record_sha256, record_json
    FROM platform_pa_shared_rule_records WHERE manifest_sha256=? ORDER BY source_path`)
    .all(manifestSha256)
    .map((row) => ({
      record: JSON.parse(row.record_json),
      source: {
        repository: releaseRow.repository,
        revision: releaseRow.revision,
        path: row.source_path,
        sha256: row.record_sha256,
        storage: 'platform-database',
      },
    }));
  const release = sourceRelease.withReplacements({
    programs: PA_SHARED_RULE_PROGRAMS,
    jurisdictions: ['PA'],
    entries,
    provenance: {
      storage: 'platform-database',
      manifestSha256,
      programCodes: [...PA_SHARED_RULE_PROGRAMS],
    },
  });

  return Object.freeze({
    manifestSha256,
    recordCount: entries.length,
    release,
  });
}
