import { DatabaseSync } from 'node:sqlite';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPostgresPool } from '../../src/database/postgresPool.js';
import { setupPlatformDatabase } from '../../src/database/postgresSetup.js';
import {
  applyPostgresSchemaReleases,
  applySqliteSchemaReleases,
  loadOrderedMigrations,
} from '../../src/database/schemaRelease.js';
import { createLogger, safeErrorMessage } from '../../src/observability/logger.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const defaultSqliteMigrationsDir = join(root, 'src', 'platform', 'migrations');
const defaultPostgresMigrationsDir = join(root, 'src', 'database', 'postgresMigrations');

function parseArgs(argv) {
  const args = { sqlite: null, migrationsDir: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--sqlite' && argv[i + 1]) {
      args.sqlite = resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--migrations-dir' && argv[i + 1]) {
      args.migrationsDir = resolve(argv[i + 1]);
      i += 1;
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const logger = createLogger({
    format: process.env.LOG_FORMAT ?? (process.env.K_SERVICE || process.env.CLOUD_RUN_JOB ? 'json' : 'text'),
    service: process.env.CLOUD_RUN_JOB ?? 'jawn-schema-release',
    revision: process.env.CLOUD_RUN_EXECUTION ?? 'local',
  });

  if (args.sqlite) {
    const migrationsDir = args.migrationsDir ?? defaultSqliteMigrationsDir;
    const migrations = loadOrderedMigrations(migrationsDir);
    const db = new DatabaseSync(args.sqlite);
    try {
      const result = applySqliteSchemaReleases(db, migrations);
      logger.info('schema_release.completed', {
        backend: 'sqlite',
        migrationsDir,
        appliedCount: result.applied.length,
        skippedCount: result.skipped.length,
        applied: result.applied,
      });
    } finally {
      db.close();
    }
    return;
  }

  const migrationsDir = args.migrationsDir ?? defaultPostgresMigrationsDir;
  const migrations = loadOrderedMigrations(migrationsDir);
  const pool = createPostgresPool();
  try {
    await setupPlatformDatabase(pool);
    const result = await applyPostgresSchemaReleases(pool, migrations);
    logger.info('schema_release.completed', {
      backend: 'postgres',
      migrationsDir,
      appliedCount: result.applied.length,
      skippedCount: result.skipped.length,
      applied: result.applied,
    });
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`Schema release failed: ${safeErrorMessage(error)}`);
  process.exit(1);
});
