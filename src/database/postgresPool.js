import pg from 'pg';

const { Pool } = pg;

const DATABASE_POOL_OPTIONS = Object.freeze({
  max: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  allowExitOnIdle: false,
});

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
  connectionString = process.env.NEON_DATABASE_URL,
  onPoolError = (error) => {
    console.error(JSON.stringify({
      level: 'error',
      event: 'database.pool_error',
      code: typeof error?.code === 'string' ? error.code : 'unexpected',
    }));
  },
} = {}) {
  if (typeof connectionString !== 'string' || connectionString.length === 0) {
    throw new Error('NEON_DATABASE_URL must be configured.');
  }

  const pool = new Pool({
    connectionString: normalizeConnectionString(connectionString),
    ...DATABASE_POOL_OPTIONS,
  });
  pool.on('error', onPoolError);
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
