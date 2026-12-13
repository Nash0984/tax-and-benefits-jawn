import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { withPostgresTransaction } from './postgresPool.js';

const PLATFORM_SCHEMA_SQL = readFileSync(
  fileURLToPath(new URL('./platformSchema.sql', import.meta.url)),
  'utf8',
);

const PLATFORM_SEED_SQL = readFileSync(
  fileURLToPath(new URL('./platformSeed.sql', import.meta.url)),
  'utf8',
);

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
}
