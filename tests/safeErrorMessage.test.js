import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeErrorMessage } from '../src/observability/logger.js';

test('a cleaned failure message keeps the reason and drops secrets, people and addresses', () => {
  const env = { DATABASE_URL: 'postgres://jawn:s3cr3t-pass@db.internal.example:5432/jawn', SESSION_SECRET: 'abc123-session' };
  const cases = [
    [`could not use ${env.DATABASE_URL}`, ['s3cr3t', 'db.internal']],
    ['password=hunter2 rejected', ['hunter2']],
    ['Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig', ['eyJ']],
    ['password authentication failed for user "jawn_admin"', ['jawn_admin']],
    ['getaddrinfo ENOTFOUND db.internal.example', ['db.internal']],
    ['connect ECONNREFUSED 10.1.2.3:5432', ['10.1.2.3']],
    ['no route to 2001:db8::17', ['db8']],
    ['mail to person@example.test bounced', ['person@']],
    ['key sk_live_51Hq9abcdefghijklmnop is invalid', ['sk_live']],
    [`session ${env.SESSION_SECRET} is short`, ['abc123-session']],
    ['bad config password: "open sesame now"', ['sesame']],
    ['could not parse {"client_secret":"zebra-crossing"}', ['zebra']],
    ['getaddrinfo ENOTFOUND db.internal', ['db.internal']],
  ];
  for (const [message, secrets] of cases) {
    const cleaned = safeErrorMessage(new Error(message), env);
    for (const secret of secrets) assert.equal(cleaned.includes(secret), false, `${message} -> ${cleaned}`);
  }
  assert.equal(safeErrorMessage(new Error('PA_SHARED_RULES_STORAGE must be either "files" or "postgres".'), {}),
    'PA_SHARED_RULES_STORAGE must be either "files" or "postgres".');
  assert.equal(safeErrorMessage(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {}), 'connect ECONNREFUSED [address]:5432');
  assert.equal(safeErrorMessage(new Error('first line\nsecond line with a row value'), {}), 'first line');
  assert.equal(safeErrorMessage(new Error('x'.repeat(900) + ' '), {}).length <= 300, true);
  assert.equal(safeErrorMessage(new Error(''), {}), 'No message was given.');
  const aggregate = new AggregateError([new Error('connect ECONNREFUSED 127.0.0.1:1')], '');
  assert.match(safeErrorMessage(aggregate, {}), /ECONNREFUSED/);
});
