import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { withPostgresTransaction } from './postgresPool.js';
import { migratePostgresAuthorityRegistry } from '../platform/postgresAuthorityRegistry.js';
import { migratePostgresProgramReferenceData } from '../rules/postgresProgramReferenceStore.js';

const PLATFORM_SCHEMA_SQL = readFileSync(
  fileURLToPath(new URL('./platformSchema.sql', import.meta.url)),
  'utf8',
);

const PLATFORM_SEED_SQL = readFileSync(
  fileURLToPath(new URL('./platformSeed.sql', import.meta.url)),
  'utf8',
);
const MEDICAID_RENEWAL_RULE_SEED = JSON.parse(readFileSync(
  fileURLToPath(new URL('./medicaidRenewalRuleSeed.json', import.meta.url)),
  'utf8',
));

function medicaidRenewalRuleSeedRecords() {
  const records = new Map(MEDICAID_RENEWAL_RULE_SEED.records.map((record) => [
    `${record.jurisdiction}:${record.id}`,
    record,
  ]));
  const manifestPath = fileURLToPath(new URL('../../rules/shared/manifest.json', import.meta.url));
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const sharedDirectory = fileURLToPath(new URL('../../rules/shared/', import.meta.url));
  for (const entry of manifest.records) {
    if (entry.program?.toLowerCase() !== 'medicaid' || !entry.path.includes('/medicaid/medicaid-renewal-')
      || !entry.source) continue;
    const path = fileURLToPath(new URL(entry.path, `file://${sharedDirectory}/`));
    const text = readFileSync(path, 'utf8');
    if (createHash('sha256').update(text).digest('hex') !== entry.sha256) {
      throw new Error(`Medicaid renewal seed does not match the shared rules manifest: ${entry.path}`);
    }
    const record = JSON.parse(text);
    if (record.program === 'medicaid' && record.id.startsWith('medicaid.renewal.')) {
      records.set(`${record.jurisdiction}:${record.id}`, record);
    }
  }
  return [...records.values()];
}

export async function applyPlatformSchema(pool) {
  await withPostgresTransaction(pool, async (client) => {
    await client.query(PLATFORM_SCHEMA_SQL);
  });
}

export async function applyPlatformSeed(pool) {
  await withPostgresTransaction(pool, async (client) => {
    await client.query(PLATFORM_SEED_SQL);
  });
}

export async function setupPlatformDatabase(pool) {
  await applyPlatformSchema(pool);
  await applyPlatformSeed(pool);
  await withPostgresTransaction(pool, async (client) => {
    for (const record of medicaidRenewalRuleSeedRecords()) {
      const recordJson = JSON.stringify(record);
      const contentSha256 = createHash('sha256').update(recordJson).digest('hex');
      await client.query(`INSERT INTO platform_medicaid_renewal_rule_records
        (rule_id, jurisdiction_code, record_json, content_sha256, created_at)
        VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (rule_id, jurisdiction_code) DO NOTHING`,
      [record.id, record.jurisdiction, recordJson, contentSha256, new Date().toISOString()]);
    }
  });
  await migratePostgresAuthorityRegistry(pool);
  await migratePostgresProgramReferenceData(pool);
}
