import { createHash } from 'node:crypto';
import { withPostgresTransaction } from '../database/postgresPool.js';
import { RULE_SOURCE_CATALOG, sourceUrl } from './ruleSourceCatalog.js';

const EXPECTED_CATALOG_SHA256 = 'f9a41f39e2c1e0073d26715f66fc2e4a68b1dc175b51898919979f0b01e04ade';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function catalogRecords() {
  const records = RULE_SOURCE_CATALOG.map((item) => ({
    id: sha256(`${item.repository}\u0000${item.id}\u0000${item.commit}`),
    catalogKey: item.id,
    repository: item.repository,
    branch: item.branch,
    commit: item.commit,
    title: item.title,
    category: item.category,
    programs: item.programs,
    jurisdictionScope: item.jurisdictionScope,
    paths: item.paths.map((entry) => (typeof entry === 'string'
      ? {
        path: entry,
        url: sourceUrl(item.repository, item.commit, entry),
        location: item.repository === 'income-verification-screens' ? 'workspace' : 'repository',
      }
      : entry)),
    notes: item.notes,
  }));
  const digest = sha256(JSON.stringify(records));
  if (digest !== EXPECTED_CATALOG_SHA256) {
    throw new Error('The PostgreSQL source-catalog migration no longer matches its reviewed catalog snapshot.');
  }
  return records;
}

function sameCatalogRows(rows, records) {
  if (rows.length !== records.length) return false;
  const byId = new Map(rows.map((row) => [row.id, row]));
  return records.every((record) => {
    const row = byId.get(record.id);
    return row
      && row.catalog_key === record.catalogKey
      && row.repository === record.repository
      && row.branch === record.branch
      && row.commit_sha === record.commit
      && row.title === record.title
      && row.category === record.category
      && row.programs_json === JSON.stringify(record.programs)
      && row.jurisdiction_scope === record.jurisdictionScope
      && row.paths_json === JSON.stringify(record.paths)
      && row.notes === record.notes;
  });
}

export function createPostgresRuleSourceCatalogMigration({ pool, clock = () => new Date() } = {}) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') {
    throw new TypeError('A PostgreSQL pool is required for the source-catalog migration.');
  }

  const records = catalogRecords();

  async function currentRows(client) {
    const { rows } = await client.query(
      `SELECT id, catalog_key, repository, branch, commit_sha, title, category, programs_json,
              jurisdiction_scope, paths_json, notes
       FROM platform_rule_source
       WHERE is_current = 1`,
    );
    return rows;
  }

  async function migrate() {
    return withPostgresTransaction(pool, async (client) => {
      const before = await currentRows(client);
      if (sameCatalogRows(before, records)) {
        return Object.freeze({ recordCount: records.length, alreadyInstalled: true });
      }

      await client.query('UPDATE platform_rule_source SET is_current = 0 WHERE is_current = 1');
      const updatedAt = clock().toISOString();
      for (const record of records) {
        await client.query(
          `INSERT INTO platform_rule_source (
             id, catalog_key, repository, branch, commit_sha, title, category, programs_json,
             jurisdiction_scope, paths_json, notes, source_review_status, transfer_status,
             primary_source_url, citation, review_note, transfer_reference,
             source_reviewed_by, source_reviewed_at, updated_at, is_current
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                     'unreviewed', 'not_started', '', '', '', '', NULL, NULL, $12, 1)
           ON CONFLICT (id) DO UPDATE SET
             catalog_key = EXCLUDED.catalog_key,
             repository = EXCLUDED.repository,
             branch = EXCLUDED.branch,
             commit_sha = EXCLUDED.commit_sha,
             title = EXCLUDED.title,
             category = EXCLUDED.category,
             programs_json = EXCLUDED.programs_json,
             jurisdiction_scope = EXCLUDED.jurisdiction_scope,
             paths_json = EXCLUDED.paths_json,
             notes = EXCLUDED.notes,
             updated_at = EXCLUDED.updated_at,
             is_current = 1`,
          [
            record.id,
            record.catalogKey,
            record.repository,
            record.branch,
            record.commit,
            record.title,
            record.category,
            JSON.stringify(record.programs),
            record.jurisdictionScope,
            JSON.stringify(record.paths),
            record.notes,
            updatedAt,
          ],
        );
      }

      const after = await currentRows(client);
      if (!sameCatalogRows(after, records)) {
        throw new Error('The PostgreSQL source-catalog migration did not install the complete reviewed catalog.');
      }
      return Object.freeze({ recordCount: records.length, alreadyInstalled: false });
    });
  }

  return Object.freeze({ recordCount: records.length, migrate });
}
