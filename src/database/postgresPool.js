import pg from 'pg';
import { createLogger } from '../observability/logger.js';

const { Pool } = pg;

const DATABASE_POOL_OPTIONS = Object.freeze({
  max: 5,
  // A database that sleeps when idle has to wake before it accepts a connection.
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30000,
  statement_timeout: 15_000,
  idle_in_transaction_session_timeout: 10_000,
  application_name: 'tax-and-benefits-jawn',
  allowExitOnIdle: false,
});

function boundedTimeoutMs(raw, fallback) {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1000 && parsed <= 120_000 ? parsed : fallback;
}

export function buildPostgresPoolConfig({
  connectionString = process.env.NEON_DATABASE_URL ?? process.env.DATABASE_URL,
  cloudSqlInstance = process.env.CLOUD_SQL_INSTANCE,
  database = process.env.PGDATABASE,
  user = process.env.PGUSER,
  password = process.env.PGPASSWORD,
  max = Number(process.env.PGPOOL_MAX ?? DATABASE_POOL_OPTIONS.max),
  sslMode = process.env.DATABASE_SSL_MODE,
  statementTimeoutMs = process.env.PG_STATEMENT_TIMEOUT_MS,
  idleInTransactionTimeoutMs = process.env.PG_IDLE_IN_TRANSACTION_TIMEOUT_MS,
} = {}) {
  const poolMax = Number.isInteger(max) && max >= 1 && max <= 50 ? max : DATABASE_POOL_OPTIONS.max;
  const baseConfig = {
    ...DATABASE_POOL_OPTIONS,
    max: poolMax,
    statement_timeout: boundedTimeoutMs(statementTimeoutMs, DATABASE_POOL_OPTIONS.statement_timeout),
    idle_in_transaction_session_timeout: boundedTimeoutMs(
      idleInTransactionTimeoutMs,
      DATABASE_POOL_OPTIONS.idle_in_transaction_session_timeout,
    ),
  };
  if (typeof connectionString === 'string' && connectionString.trim().length > 0) {
    const config = {
      ...baseConfig,
      connectionString: normalizeConnectionString(connectionString.trim()),
    };
    if (sslMode === 'require') {
      config.ssl = { rejectUnauthorized: true };
    }
    return config;
  }

  if (typeof cloudSqlInstance === 'string' && cloudSqlInstance.trim().length > 0) {
    if (!database || !user) {
      throw new Error('PGDATABASE and PGUSER must be configured when using CLOUD_SQL_INSTANCE.');
    }
    return {
      ...baseConfig,
      host: `/cloudsql/${cloudSqlInstance.trim()}`,
      database,
      user,
      password,
    };
  }

  throw new Error('DATABASE_URL, NEON_DATABASE_URL, or CLOUD_SQL_INSTANCE must be configured.');
}

function normalizeConnectionString(raw) {
  try {
    const parsed = new URL(raw);
    const sslmode = parsed.searchParams.get('sslmode');
    if (sslmode === 'require' || sslmode === 'prefer' || sslmode === 'verify-ca') {
      parsed.searchParams.set('sslmode', 'verify-full');
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

export function isPostgresPool(candidate) {
  return Boolean(candidate && typeof candidate.query === 'function' && typeof candidate.connect === 'function');
}

export function createPostgresPool({
  connectionString = process.env.NEON_DATABASE_URL ?? process.env.DATABASE_URL,
  cloudSqlInstance = process.env.CLOUD_SQL_INSTANCE,
  database = process.env.PGDATABASE,
  user = process.env.PGUSER,
  password = process.env.PGPASSWORD,
  max = Number(process.env.PGPOOL_MAX ?? DATABASE_POOL_OPTIONS.max),
  sslMode = process.env.DATABASE_SSL_MODE,
  logger = createLogger({ format: process.env.K_SERVICE ? 'json' : 'text' }),
  onPoolError,
} = {}) {
  const config = buildPostgresPoolConfig({
    connectionString,
    cloudSqlInstance,
    database,
    user,
    password,
    max,
    sslMode,
  });
  const pool = new Pool(config);
  pool.on('error', onPoolError ?? ((error) => {
    const code = typeof error?.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(error.code)
      ? error.code : 'unexpected';
    logger.error('database.pool_error', {
      message: `PostgreSQL pool reported ${code}.`,
      code,
      error,
    });
  }));
  return pool;
}

export async function withPostgresTransaction(pool, operation) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the operation failure; the pool will discard a broken client.
    }
    throw error;
  } finally {
    client.release();
  }
}
