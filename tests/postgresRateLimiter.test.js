import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import { createServer } from '../src/server/createServer.js';
import { cleanUpEarlierRateLimitRows, createPostgresRateLimiter } from '../src/server/rateLimiter.js';
import { parseRuntimeConfig } from '../src/config/runtimeConfig.js';
import { clientIpForRequest } from '../src/server/httpHelpers.js';
import { createLogger } from '../src/observability/logger.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

test('clientIpForRequest ignores forwarded headers unless trustProxy is enabled and prevents spoofing', () => {
  const spoofedRequest = {
    headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.42' },
    socket: { remoteAddress: '127.0.0.1' },
  };
  assert.equal(clientIpForRequest(spoofedRequest, false), '127.0.0.1');
  assert.equal(clientIpForRequest(spoofedRequest, true), '203.0.113.42');

  const malformedHeader = {
    headers: { 'x-forwarded-for': 'not-an-ip, also-bad' },
    socket: { remoteAddress: '10.0.0.5' },
  };
  assert.equal(clientIpForRequest(malformedHeader, true), '10.0.0.5');

  const ipv6Header = {
    headers: { 'x-forwarded-for': '2001:db8::1, [2001:db8::2]' },
    socket: { remoteAddress: '::1' },
  };
  assert.equal(clientIpForRequest(ipv6Header, true), '2001:db8::2');
});

test('rate-limit cleanup logs outcomes without changing decisions or exposing client keys', async () => {
  const lines = [];
  const logger = createLogger({
    format: 'json',
    stdout: { write: (line) => lines.push(line) },
    stderr: { write: (line) => lines.push(line) },
  });
  const nowMs = Date.parse('2026-12-22T12:00:00.000Z');
  let failPrune = true;
  const pool = {
    async query(sql) {
      if (sql.startsWith('INSERT')) {
        return { rows: [{ hit_count: '1', expires_at_ms: String(nowMs + 60_000) }] };
      }
      if (failPrune) {
        throw Object.assign(new Error('private database endpoint and password'), { code: '08006' });
      }
      return { rowCount: 3, rows: [] };
    },
  };
  const limiter = createPostgresRateLimiter({
    pool,
    scope: 'agency:agency-a:public_posts',
    limit: 2,
    windowMs: 60_000,
    clock: () => new Date(nowMs),
    pruneEvery: 1,
    logger,
  });

  const allowed = await limiter.hit('203.0.113.99');
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.count, 1);
  await new Promise((resolve) => setImmediate(resolve));
  const failed = JSON.parse(lines[0]);
  assert.equal(failed.event, 'rate_limit.prune_failed');
  assert.equal(failed.scope, 'agency:agency-a:public_posts');
  assert.equal(failed.error.code, '08006');
  assert.equal(Number.isFinite(failed.durationMs), true);

  failPrune = false;
  assert.equal(await limiter.prune(), 3);
  const completed = JSON.parse(lines[1]);
  assert.equal(completed.event, 'rate_limit.prune_completed');
  assert.equal(completed.deletedCount, 3);
  assert.equal(Number.isFinite(completed.durationMs), true);
  assert.equal(lines.join('').includes('203.0.113.99'), false);
  assert.equal(lines.join('').includes('private database endpoint'), false);
});

test('createPostgresRateLimiter shares counts across instances, hashes keys, resets on expiry, and prunes expired rows', async (t) => {
  const pg = await createPostgresPlatformFixture();
  t.after(() => pg.close());

  let now = Date.parse('2026-12-22T12:00:00.000Z');
  const clock = () => new Date(now);
  const instanceA = createPostgresRateLimiter({ pool: pg.pool, scope: 'test:sign_ins', limit: 2, windowMs: 60_000, clock, pruneEvery: 0 });
  const instanceB = createPostgresRateLimiter({ pool: pg.pool, scope: 'test:sign_ins', limit: 2, windowMs: 60_000, clock, pruneEvery: 0 });

  const first = await instanceA.hit('203.0.113.99');
  assert.equal(first.allowed, true);
  assert.equal(first.count, 1);

  const second = await instanceB.hit('203.0.113.99');
  assert.equal(second.allowed, true);
  assert.equal(second.count, 2);

  const third = await instanceA.hit('203.0.113.99');
  assert.equal(third.allowed, false);
  assert.equal(third.count, 3);
  assert.equal(third.retryAfterSeconds, 60);

  // Confirm raw IP addresses are never stored in PostgreSQL.
  const stored = await pg.pool.query('SELECT bucket_key FROM platform_rate_limit_windows WHERE scope = $1', ['test:sign_ins']);
  assert.equal(stored.rows.length, 1);
  assert.equal(stored.rows[0].bucket_key.includes('203.0.113.99'), false);
  assert.equal(stored.rows[0].bucket_key.length, 64);

  // Advance past the window: counter resets atomically.
  now += 60_001;
  const afterWindow = await instanceB.hit('203.0.113.99');
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.count, 1);

  // Prune removes expired rows.
  now += 60_001;
  const deleted = await instanceA.prune();
  assert.equal(deleted, 1);
});

test('two createServer instances backed by one PostgreSQL pool share rate limits and honor trustProxy', async (t) => {
  const pg = await createPostgresPlatformFixture();
  t.after(() => pg.close());
  const lines = [];
  const logger = createLogger({
    format: 'json',
    stdout: { write: (line) => lines.push(line) },
    stderr: { write: (line) => lines.push(line) },
  });

  const now = Date.parse('2026-12-22T15:00:00.000Z');
  const common = {
    tenants: [],
    neutralHostnames: ['127.0.0.1'],
    ruleSets: [],
    publicDirectory: new URL('../public', import.meta.url).pathname,
    staffAuthMode: 'clerk',
    platformReferenceDb: pg.pool,
    trustProxy: true,
    clock: () => new Date(now),
    rateLimits: { publicPostsPerMinute: 2, signInsPerMinute: 2 },
    logger,
  };
  const serverA = createServer(common);
  const serverB = createServer(common);
  await new Promise((resolve) => serverA.listen(0, '127.0.0.1', resolve));
  await new Promise((resolve) => serverB.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => serverA.close(resolve)));
  t.after(() => new Promise((resolve) => serverB.close(resolve)));

  const postTo = (server, xForwardedFor) => fetch(`http://127.0.0.1:${server.address().port}/api/finder/screen`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': xForwardedFor },
    body: JSON.stringify({}),
  });

  // Same rightmost real client IP with different spoofed left-side prefixes shares one limit across serverA and serverB.
  const r1 = await postTo(serverA, '198.51.100.1, 203.0.113.10');
  assert.notEqual(r1.status, 429);
  const r2 = await postTo(serverB, '198.51.100.2, 203.0.113.10');
  assert.notEqual(r2.status, 429);
  const r3 = await postTo(serverA, '198.51.100.3, 203.0.113.10');
  assert.equal(r3.status, 429);
  assert.ok(Number(r3.headers.get('retry-after')) >= 1);

  // A different real client IP still has its own budget.
  const otherClient = await postTo(serverB, '198.51.100.4, 203.0.113.11');
  assert.notEqual(otherClient.status, 429);
  const deniedEvent = lines.map((line) => JSON.parse(line))
    .findLast((event) => event.event === 'http.request.rejected' && event.status === 429);
  assert.ok(deniedEvent);
  assert.equal(deniedEvent.outcome, 'rejected');
  assert.equal(typeof deniedEvent.requestId, 'string');
  assert.equal(lines.join('').includes('203.0.113.10'), false);
  assert.equal(lines.join('').includes('203.0.113.11'), false);
});

test('stored keys need the server secret to be matched to an address', async () => {
  const stored = [];
  const pool = { async query(_sql, values) {
    stored.push(values[1]);
    return { rows: [{ hit_count: '1', expires_at_ms: String(Date.now() + 60_000) }] };
  } };
  const limiter = (secret) => createPostgresRateLimiter({ pool, scope: 'sign_ins', limit: 2, windowMs: 60_000, secret });
  await limiter('a'.repeat(32)).hit('203.0.113.99');
  await limiter('a'.repeat(32)).hit('203.0.113.99');
  await limiter('b'.repeat(32)).hit('203.0.113.99');
  await limiter(undefined).hit('203.0.113.99');
  assert.equal(stored[0], createHmac('sha256', 'a'.repeat(32)).update('203.0.113.99').digest('hex'));
  assert.equal(stored[1], stored[0], 'instances with one secret share a count');
  assert.notEqual(stored[2], stored[0]);
  const unkeyed = createHash('sha256').update('203.0.113.99').digest('hex');
  assert.equal(stored.includes(unkeyed), false);
});

test('rows from an earlier process are deleted at start and once more when the last has expired', async (t) => {
  const pg = await createPostgresPlatformFixture();
  t.after(() => pg.close());
  const start = Date.parse('2026-12-26T12:00:00.000Z');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = start;
  const clock = () => new Date(now);
  const logger = { error: (event) => assert.fail(event) };
  const stored = async () => (await pg.pool.query('SELECT count(*)::int AS stored FROM platform_rate_limit_windows')).rows[0].stored;
  await pg.pool.query(
    `INSERT INTO platform_rate_limit_windows (scope, bucket_key, window_start_ms, hit_count, expires_at_ms)
     VALUES ('invitations', 'ended', $1, 1, $2), ('invitations', 'running', $1, 1, $3)`,
    [start - 60_000, start - 1, start + 40_000],
  );
  const queries = [];
  const pool = { ending: false, query: (...args) => { queries.push(args[0]); return pg.pool.query(...args); } };

  await cleanUpEarlierRateLimitRows({ pool, logger, clock });
  assert.equal(await stored(), 1);
  now = start + 41_000;
  t.mock.timers.tick(41_000);
  assert.equal(queries.length, 3);
  while (await stored() > 0) await new Promise(setImmediate);
  t.mock.timers.tick(24 * 3_600_000);
  assert.equal(queries.length, 3, 'nothing repeats');

  await cleanUpEarlierRateLimitRows({ pool, logger, clock });
  t.mock.timers.tick(24 * 3_600_000);
  assert.equal(queries.length, 5, 'an empty table needs no second cleanup');
});

test('a failed cleanup at start is logged without stopping the server', async () => {
  const lines = [];
  const logger = createLogger({ stdout: { write: (line) => lines.push(line) }, stderr: { write: (line) => lines.push(line) } });
  await cleanUpEarlierRateLimitRows({ pool: { async query() { throw new Error('down'); } }, logger });
  assert.equal(lines.some((line) => line.includes('rate_limit.cleanup_failed')), true);
});

test('a failed cleanup is tried again but does not go on for ever', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let deletes = 0;
  let down = true;
  const pool = { ending: false, async query(sql) {
    if (sql.startsWith('DELETE')) {
      deletes += 1;
      if (down) throw new Error('down');
      return { rowCount: 1 };
    }
    return { rows: [{ hit_count: '1', expires_at_ms: String(Date.now() + 60_000) }] };
  } };
  const limiter = createPostgresRateLimiter({ pool, scope: 'sign_ins', limit: 2, windowMs: 60_000, logger: { info() {}, error() {} } });
  const passWindows = async (count) => {
    for (let passed = 0; passed < count; passed += 1) {
      t.mock.timers.tick(61_000);
      await new Promise(setImmediate);
    }
  };
  await limiter.hit('203.0.113.1');
  await passWindows(10);
  assert.equal(deletes, 3);

  down = false;
  await limiter.hit('203.0.113.1');
  await passWindows(10);
  assert.equal(deletes, 4);
});

test('rows are deleted after their window ends, and an unused limiter never queries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-26T12:00:00.000Z') });
  const settle = () => new Promise(setImmediate);
  const rows = new Map();
  let deletes = 0;
  const pool = { ending: false, async query(sql, values) {
    if (sql.startsWith('DELETE')) {
      deletes += 1;
      for (const [key, expires] of rows) if (expires <= values[0]) rows.delete(key);
      return { rowCount: 0 };
    }
    rows.set(values[1], values[3]);
    return { rows: [{ hit_count: '1', expires_at_ms: String(values[3]) }] };
  } };
  const logger = { info() {}, error() {} };
  const limiter = createPostgresRateLimiter({ pool, scope: 'sign_ins', limit: 2, windowMs: 60_000, logger });

  t.mock.timers.tick(3_600_000);
  await settle();
  assert.equal(deletes, 0, 'an unused limiter never queries');

  await limiter.hit('203.0.113.1');
  t.mock.timers.tick(50_000);
  await limiter.hit('203.0.113.2');
  t.mock.timers.tick(11_000);
  await settle();
  assert.equal(deletes, 1);
  assert.equal(rows.size, 1, 'the later row has not expired yet');
  t.mock.timers.tick(61_000);
  await settle();
  assert.equal(deletes, 2);
  assert.equal(rows.size, 0);

  t.mock.timers.tick(24 * 3_600_000);
  await settle();
  assert.equal(deletes, 2, 'nothing repeats once the limiter is unused');

  await limiter.hit('203.0.113.3');
  pool.ending = true;
  t.mock.timers.tick(61_000);
  await settle();
  assert.equal(deletes, 2, 'a server that is closing its database does not query it');
});

test('a hosted start without a server secret still starts, and says the secret is not set', () => {
  for (const env of [{ APP_ENV: 'production' }, { APP_ENV: 'staging' }, { K_SERVICE: 'service' },
    { APP_ENV: 'production', RATE_LIMIT_SECRET: 'short' }]) {
    assert.equal(parseRuntimeConfig(env).secretsConfigured.rateLimitSecret, false);
  }
  const set = parseRuntimeConfig({ APP_ENV: 'production', RATE_LIMIT_SECRET: 'z'.repeat(32) });
  assert.equal(set.secretsConfigured.rateLimitSecret, true);
  assert.equal(JSON.stringify(set).includes('zzz'), false);
});

test('a secret too short to protect addresses is not used', async () => {
  const stored = [];
  const pool = { async query(_sql, values) {
    stored.push(values[1]);
    return { rows: [{ hit_count: '1', expires_at_ms: String(Date.now() + 60_000) }] };
  } };
  await createPostgresRateLimiter({ pool, scope: 'sign_ins', limit: 2, windowMs: 60_000, secret: 'short' }).hit('203.0.113.99');
  assert.match(stored[0], /^[a-f0-9]{64}$/);
  assert.notEqual(stored[0], createHmac('sha256', 'short').update('203.0.113.99').digest('hex'));
});
