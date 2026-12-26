import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createLogger } from '../observability/logger.js';

// Counts hits per key in fixed windows. hit() says whether this one is within the limit and, if not, how long until the window ends.
// Windows end on their own, so memory holds only the keys seen in the last window.
export function createRateLimiter({ limit, windowMs, clock = () => new Date() }) {
  const windows = new Map();
  const PRUNE_ABOVE = 2000;

  function prune(time) {
    for (const [key, entry] of windows) if (time - entry.start >= windowMs) windows.delete(key);
  }

  function hit(key) {
    const time = clock().getTime();
    if (windows.size > PRUNE_ABOVE) prune(time);
    let entry = windows.get(key);
    if (entry === undefined || time - entry.start >= windowMs) {
      entry = { start: time, count: 0 };
      windows.set(key, entry);
    }
    entry.count += 1;
    return { count: entry.count, limit, allowed: entry.count <= limit, retryAfterSeconds: Math.max(1, Math.ceil((entry.start + windowMs - time) / 1000)) };
  }

  return { hit, size: () => windows.size };
}

// Used when no server secret is configured (local development and tests). It is
// never stored, so stored keys cannot be matched to addresses. Limits then last
// only as long as this process and are not shared between instances.
const processSecret = randomBytes(32);

const DELETE_EXPIRED = 'DELETE FROM platform_rate_limit_windows WHERE expires_at_ms <= $1';

// A window that has just ended is cleaned up a moment later, once its rows count as expired.
const CLEANUP_DELAY_MS = 1000;

// Rows left by an earlier process are deleted when the server starts. After that each
// limiter cleans up after its own use. Nothing here repeats on a timer, because one query
// every few minutes keeps a database awake that would otherwise sleep while nobody uses it.
export async function deleteExpiredRateLimitRows({ pool, logger, clock = () => new Date() }) {
  try {
    await pool.query(DELETE_EXPIRED, [clock().getTime()]);
  } catch (error) {
    logger.error('rate_limit.cleanup_failed', { error });
  }
}

// Shared PostgreSQL-backed fixed-window rate limiter for multi-instance and restart-safe deployments.
// Keys are stored as HMAC-SHA-256 under the server secret. A plain hash of an address can
// be reversed by hashing every possible address, so the secret is what protects them.
export function createPostgresRateLimiter({
  pool,
  scope,
  limit,
  windowMs,
  clock = () => new Date(),
  pruneEvery = 200,
  secret,
  logger = createLogger({ format: process.env.K_SERVICE ? 'json' : 'text' }),
}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('A PostgreSQL pool with query() is required for createPostgresRateLimiter.');
  }
  if (typeof scope !== 'string' || !scope.trim()) {
    throw new TypeError('A non-empty rate-limit scope is required.');
  }
  let callsSincePrune = 0;
  let cleanupTimer = null;
  let usedSinceScheduled = false;

  async function prune(nowMs = clock().getTime()) {
    const operationId = randomUUID();
    const startedAt = performance.now();
    try {
      const result = await pool.query(DELETE_EXPIRED, [nowMs]);
      const deletedCount = result.rowCount ?? 0;
      logger.info('rate_limit.prune_completed', {
        operationId,
        scope,
        deletedCount,
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      });
      return deletedCount;
    } catch (error) {
      logger.error('rate_limit.prune_failed', {
        operationId,
        scope,
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        error,
      });
      throw error;
    }
  }

  // One cleanup runs after the window of the first hit has ended. Hits that arrive while it
  // is waiting get one more, so every row is deleted and the last use is followed by silence.
  function scheduleCleanup() {
    if (cleanupTimer) {
      usedSinceScheduled = true;
      return;
    }
    cleanupTimer = setTimeout(() => {
      cleanupTimer = null;
      if (pool.ending) return;
      if (usedSinceScheduled) {
        usedSinceScheduled = false;
        scheduleCleanup();
      }
      prune().catch(() => undefined);
    }, windowMs + CLEANUP_DELAY_MS);
    cleanupTimer.unref?.();
  }

  async function hit(key) {
    const nowMs = clock().getTime();
    const expiresAtMs = nowMs + windowMs;
    const bucketKey = createHmac('sha256', secret?.length >= 32 ? secret : processSecret).update(String(key ?? 'unknown')).digest('hex');
    const { rows } = await pool.query(
      `INSERT INTO platform_rate_limit_windows (scope, bucket_key, window_start_ms, hit_count, expires_at_ms)
       VALUES ($1, $2, $3, 1, $4)
       ON CONFLICT (scope, bucket_key) DO UPDATE SET
         window_start_ms = CASE
           WHEN platform_rate_limit_windows.expires_at_ms <= $3 THEN EXCLUDED.window_start_ms
           ELSE platform_rate_limit_windows.window_start_ms
         END,
         hit_count = CASE
           WHEN platform_rate_limit_windows.expires_at_ms <= $3 THEN 1
           ELSE platform_rate_limit_windows.hit_count + 1
         END,
         expires_at_ms = CASE
           WHEN platform_rate_limit_windows.expires_at_ms <= $3 THEN EXCLUDED.expires_at_ms
           ELSE platform_rate_limit_windows.expires_at_ms
         END
       RETURNING window_start_ms, hit_count, expires_at_ms`,
      [scope, bucketKey, nowMs, expiresAtMs],
    );
    scheduleCleanup();
    callsSincePrune += 1;
    if (pruneEvery > 0 && callsSincePrune >= pruneEvery) {
      callsSincePrune = 0;
      prune(nowMs).catch(() => undefined);
    }
    const row = rows[0];
    const count = Number(row.hit_count);
    const windowEndMs = Number(row.expires_at_ms);
    return {
      count,
      limit,
      allowed: count <= limit,
      retryAfterSeconds: Math.max(1, Math.ceil((windowEndMs - nowMs) / 1000)),
    };
  }

  return { hit, prune };
}
