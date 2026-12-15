import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SharedRuleError, createSharedRuleRelease, sharedRuleHash } from '../rules/shared/release.js';
import { parseJurisdictionTree } from '../rules/shared/jurisdictionTree.js';

const jurisdictionTree = parseJurisdictionTree(readFileSync(
  fileURLToPath(new URL('../../rules/shared/jurisdictions.json', import.meta.url)),
  'utf8',
));

function invalidRule(message) {
  throw new SharedRuleError('release_integrity', message);
}

function parseRecord(row) {
  if (typeof row.record_json !== 'string'
    || sharedRuleHash(row.record_json) !== row.content_sha256) {
    invalidRule('A Medicaid renewal rule in PostgreSQL failed its content hash check.');
  }
  let record;
  try {
    record = JSON.parse(row.record_json);
  } catch {
    invalidRule('A Medicaid renewal rule in PostgreSQL is not valid JSON.');
  }
  if (record?.format !== 'rule-record/1'
    || record.id !== row.rule_id
    || record.program !== 'medicaid'
    || String(record.jurisdiction).toLowerCase() !== String(row.jurisdiction_code).toLowerCase()
    || !Array.isArray(record.versions)
    || !record.renewalApplicability
      && record.kind !== 'parameter'
      && record.id !== 'medicaid.renewal.ex-parte-sufficiency') {
    invalidRule('A Medicaid renewal rule in PostgreSQL has an invalid identity or shape.');
  }
  for (const version of record.versions) {
    for (const basis of version.legal_basis ?? []) {
      if (typeof basis.quote !== 'string' || typeof basis.quote_sha256 !== 'string'
        || sharedRuleHash(basis.quote) !== basis.quote_sha256) {
        invalidRule('A Medicaid renewal rule in PostgreSQL has a mismatched primary-source quote hash.');
      }
    }
  }
  return record;
}

export function createPostgresMedicaidRenewalRuleStore(pool) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('A PostgreSQL query pool is required for Medicaid renewal rules.');
  }

  return {
    async loadRelease() {
      const result = await pool.query(`SELECT rule_id, jurisdiction_code, record_json, content_sha256
        FROM platform_medicaid_renewal_rule_records
        ORDER BY lower(jurisdiction_code), lower(rule_id)`);
      if (!result.rows.length) {
        invalidRule('No Medicaid renewal rules are available in the platform database.');
      }
      const rows = result.rows.map((row) => ({
        ...row,
        record: parseRecord(row),
      }));
      const releaseSource = rows.map((row) =>
        `${row.jurisdiction_code}:${row.rule_id}:${row.content_sha256}`).join('\n');
      const revision = createHash('sha1').update(releaseSource).digest('hex');
      const manifestSha256 = createHash('sha256').update(releaseSource).digest('hex');
      const records = rows.map((row) => ({
        record: row.record,
        source: {
          repository: 'platform-postgresql',
          revision,
          path: `platform_medicaid_renewal_rule_records/${row.jurisdiction_code}/${row.rule_id}`,
          sha256: row.content_sha256,
        },
      }));
      return createSharedRuleRelease(records, {
        repository: 'platform-postgresql',
        revision,
        manifestSha256,
        recordCount: records.length,
        versionCount: records.reduce((count, { record }) => count + record.versions.length, 0),
      }, jurisdictionTree);
    },
  };
}
