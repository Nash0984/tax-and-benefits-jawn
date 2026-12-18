import assert from 'node:assert/strict';
import test from 'node:test';
import { trimTrailingSlashes } from '../src/server/trimTrailingSlashes.js';

test('trims every trailing slash and nothing else', () => {
  assert.equal(trimTrailingSlashes('https://issuer.example.org///'), 'https://issuer.example.org');
  assert.equal(trimTrailingSlashes('https://issuer.example.org'), 'https://issuer.example.org');
  assert.equal(trimTrailingSlashes('/a//b/'), '/a//b');
  assert.equal(trimTrailingSlashes('///'), '');
  assert.equal(trimTrailingSlashes(''), '');
  assert.equal(trimTrailingSlashes(null), '');
  assert.equal(trimTrailingSlashes(undefined), '');
});

test('stays fast on a long run of slashes that does not end the string', () => {
  const hostile = `${'/'.repeat(200000)}x`;
  const started = process.hrtime.bigint();
  assert.equal(trimTrailingSlashes(hostile), hostile);
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(elapsedMs < 200, `took ${elapsedMs} ms`);
});
