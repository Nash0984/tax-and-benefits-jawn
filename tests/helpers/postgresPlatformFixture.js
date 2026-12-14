import { randomUUID } from 'node:crypto';
import { createPostgresPool } from '../../src/database/postgresPool.js';
import { setupPlatformDatabase } from '../../src/database/postgresSetup.js';
import { createPostgresPlatformOwner } from '../../src/platform/postgresPlatformOwner.js';
import { createPostgresRuleSourceCatalogMigration } from '../../src/platform/postgresRuleSourceCatalogMigration.js';

function quoteIdentifier(value) {
  if (!/^[a-z][a-z0-9_]*$/.test(value)) throw new Error('Invalid test schema name.');
  return `"${value}"`;
}

function localTestConnectionString() {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) {
    throw new Error('Run PostgreSQL-backed platform tests through npm test.');
  }
  const url = new URL(connectionString);
  if (url.hostname !== '127.0.0.1' || url.pathname !== '/postgres') {
    throw new Error('Platform tests require the temporary loopback PostgreSQL server.');
  }
  return url;
}

export async function createPostgresPlatformFixture({ clock, seedRuleSourceCatalog = false } = {}) {
  const baseUrl = localTestConnectionString();
  const schemaName = `test_platform_${randomUUID().replaceAll('-', '')}`;
  const quotedSchema = quoteIdentifier(schemaName);
  const administrator = createPostgresPool({ connectionString: baseUrl.toString() });
  let pool;
  let closed = false;

  try {
    await administrator.query(`CREATE SCHEMA ${quotedSchema}`);
    const scopedUrl = new URL(baseUrl);
    scopedUrl.searchParams.set('options', `-c search_path=${schemaName}`);
    pool = createPostgresPool({ connectionString: scopedUrl.toString() });
    await setupPlatformDatabase(pool);
    if (seedRuleSourceCatalog) {
      await createPostgresRuleSourceCatalogMigration({ pool, clock }).migrate();
    }
    const platform = createPostgresPlatformOwner({ pool, clock });
    return {
      pool,
      platform,
      schemaName,
      connectionString: scopedUrl.toString(),
      async close() {
        if (closed) return;
        closed = true;
        try {
          await pool.end();
        } finally {
          try {
            await administrator.query(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
          } finally {
            await administrator.end();
          }
        }
      },
    };
  } catch (error) {
    if (pool) await pool.end();
    try {
      await administrator.query(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
    } finally {
      await administrator.end();
    }
    throw error;
  }
}
